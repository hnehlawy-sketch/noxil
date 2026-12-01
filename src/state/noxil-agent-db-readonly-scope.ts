import { AsyncLocalStorage } from "node:async_hooks";
import { normalizeAgentId } from "@noxil/normalization-core/agent-id";
import { beginPostgresReadOnlyTransaction } from "../infra/postgres-sync/transaction.js";
import { registerProcessExitCleanup } from "../infra/process-exit-cleanup.js";
import { isPostgresSqlConnection, type EngineConnection } from "../infra/sql-connection.js";
import { SQLITE_IDLE_HANDLE_TTL_MS } from "../infra/sqlite-handle-lifecycle.js";
import { runSqliteReadOperationSync } from "../infra/sqlite-schema-facts.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { runInDetachedAsyncContext } from "../shared/detached-async-context.js";
import { resolveGlobalSingleton } from "../shared/global-singleton.js";
import type { NoxilAgentDatabaseOptions } from "./noxil-agent-db-contract.js";
import {
  createNoxilAgentDatabaseClaim,
  isNoxilAgentDatabasePathCurrent,
  findNoxilAgentDatabaseIdentity,
} from "./noxil-agent-db-identity.js";
import {
  openNoxilAgentDatabaseReadOnly,
  readNoxilAgentDatabase,
  readNoxilAgentDatabaseSnapshot,
  withFreshNoxilAgentDatabaseReadOnly,
  type NoxilAgentDatabaseReadOnlyResult,
  type NoxilAgentReadOnlyDatabase,
  type NoxilAgentReadOnlyDatabaseHandle,
} from "./noxil-agent-db-readonly-open.js";
import { registerNoxilAgentDatabaseSyncResource } from "./noxil-agent-db-resources.js";
import { assertAgentDatabaseTerminalOpenAllowed } from "./noxil-agent-db-terminal.js";
import {
  adoptNoxilAgentDatabaseValidation,
  getNoxilAgentDatabaseValidation,
  type NoxilAgentDatabaseReadValidation,
} from "./noxil-agent-db-validation-cache.js";
import { describeAgentDatabaseValidationMismatch } from "./noxil-agent-db-validation-facts.js";
import { observeNoxilDatabaseMaintenanceResource } from "./noxil-state-db-async-lifecycle.js";

export type NoxilAgentDatabaseReadOnlyBehavior = {
  allowExtension?: boolean;
  /** Consume admission and read kernels in one synchronous deferred transaction. */
  snapshot?: boolean;
};

type ReadTarget = NoxilAgentDatabaseOptions & { agentId: string; path: string };
type ReadScopeTarget = {
  agentId: string;
  path: string;
  validation?: NoxilAgentDatabaseReadValidation;
  assertSourceCurrent?: () => void;
};
type SnapshotHold = { database?: NoxilAgentReadOnlyDatabaseHandle; end?: () => void };
const readOnlyScope = new AsyncLocalStorage<NoxilAgentDatabaseReadOnlyScope>();
const log = createSubsystemLogger("state/agent-db");
type ReadOnlyScopes = {
  paths: Map<string, NoxilAgentDatabaseReadOnlyScope>;
  active: Set<NoxilAgentDatabaseReadOnlyScope>;
  unregisterExit?: () => void;
};
const retainedScopes = resolveGlobalSingleton<ReadOnlyScopes>(
  Symbol.for("noxil.agentDatabaseReadOnlyScopes"),
  () => ({ paths: new Map(), active: new Set() }),
);

/** One logical reader, revoked by its caller, database lifecycle, or idle expiry. */
export class NoxilAgentDatabaseReadOnlyScope {
  private database?: NoxilAgentReadOnlyDatabaseHandle;
  private retainedValidation?: NoxilAgentDatabaseReadValidation;
  private target?: ReadScopeTarget;
  private idleTimer?: ReturnType<typeof setTimeout>;
  private unregisterResource?: () => void;
  private borrowers = 0;
  private snapshotHold?: SnapshotHold;

  constructor(private readonly cached = false) {}

  get hasRetainedConnection(): boolean {
    return this.database !== undefined;
  }

  invalidateProjection(
    databaseIdentity: string,
    invalidate: (database: EngineConnection) => void,
  ): void {
    if (
      this.database &&
      findNoxilAgentDatabaseIdentity(this.database)?.identity === databaseIdentity
    ) {
      invalidate(this.database.db);
    }
  }

  closeIfIdle(): void {
    if (this.borrowers === 0 && (!this.database?.db.isOpen || !this.database.db.isTransaction)) {
      this.discardConnection();
    }
  }

  close(): void {
    clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.database?.close();
    this.database = undefined;
    this.retainedValidation = undefined;
    this.borrowers = 0;
    if (this.target && retainedScopes.paths.get(this.target.path) === this) {
      retainedScopes.paths.delete(this.target.path);
    }
    // Descendant async contexts retain this object after run returns. Revoke reuse first.
    this.target = undefined;
    this.unregisterResource?.();
    this.unregisterResource = undefined;
    retainedScopes.active.delete(this);
    if (retainedScopes.active.size === 0) {
      retainedScopes.unregisterExit?.();
      retainedScopes.unregisterExit = undefined;
    }
  }

  private discardConnection(): void {
    const target = this.target;
    this.close();
    // Replacing a connection does not end the caller's still-active read scope.
    if (!this.cached) {
      this.target = target;
    }
  }

  private touch(): void {
    if (!this.database) {
      return;
    }
    if (this.idleTimer) {
      this.idleTimer.refresh();
      return;
    }
    this.idleTimer = runInDetachedAsyncContext(() =>
      setTimeout(() => {
        this.idleTimer = undefined;
        try {
          this.closeIfIdle();
        } catch (error) {
          log.warn("Idle agent read-only database cleanup failed", {
            path: this.database?.path,
            error,
          });
        } finally {
          this.touch();
        }
      }, SQLITE_IDLE_HANDLE_TTL_MS),
    );
    this.idleTimer.unref();
  }

  run<T>(target: ReadScopeTarget, operation: () => T): T {
    if (this.target?.agentId !== target.agentId || this.target.path !== target.path) {
      this.close();
    }
    this.target = target;
    return readOnlyScope.run(this, operation);
  }

  matches(agentId: string, pathname: string): boolean {
    return this.target?.agentId === agentId && this.target.path === pathname;
  }

  /** PostgreSQL reads in one serialized task share a single read-only snapshot. */
  async runInSnapshot<T>(operation: () => Promise<T>): Promise<T> {
    const hold: SnapshotHold = {};
    this.snapshotHold = hold;
    try {
      return await operation();
    } finally {
      this.snapshotHold = undefined;
      this.endSnapshotHold(hold);
    }
  }

  private endSnapshotHold(hold: SnapshotHold): void {
    const { database, end } = hold;
    hold.database = hold.end = undefined;
    if (database) {
      end?.();
      this.releaseBorrow(database);
    }
  }

  private acquire(options: NoxilAgentDatabaseOptions) {
    const finish = (database: NoxilAgentReadOnlyDatabaseHandle) => {
      const requestedAgentId = normalizeAgentId(options.agentId);
      if (database.agentId !== requestedAgentId) {
        throw new Error(
          `Noxil agent database ${database.path} belongs to agent ${database.agentId}; requested agent ${requestedAgentId}.`,
        );
      }
      observeNoxilDatabaseMaintenanceResource(this.unregisterResource);
      this.touch();
      return { found: true, database } as const;
    };
    if (
      this.database &&
      ((this.retainedValidation &&
        Atomics.load(new Int32Array(this.retainedValidation.valid), 0) !== 1) ||
        !isNoxilAgentDatabasePathCurrent(this.database))
    ) {
      this.discardConnection();
    }
    if (this.database) {
      assertAgentDatabaseTerminalOpenAllowed(this.database.path);
    }
    if (!this.database) {
      const opened = openNoxilAgentDatabaseReadOnly(options);
      if (!opened.found) {
        this.discardConnection();
        return opened;
      }
      this.database = opened.database;
      this.target = { ...this.target, agentId: this.database.agentId, path: this.database.path };
      try {
        this.unregisterResource = registerNoxilAgentDatabaseSyncResource({
          agentId: this.target.agentId,
          path: this.target.path,
          revoke: () => this.close(),
          close: () => this.close(),
        });
        retainedScopes.active.add(this);
        if (this.cached) {
          retainedScopes.paths.set(this.database.path, this);
        }
        retainedScopes.unregisterExit ??= registerProcessExitCleanup(() => {
          for (const scope of retainedScopes.active) {
            scope.close();
          }
        });
      } catch (error) {
        this.discardConnection();
        throw error;
      }
    }
    const database = this.database;
    const validation = this.target?.validation;
    if (validation && !adoptNoxilAgentDatabaseValidation(database, validation)) {
      throw new Error(
        `Session reader validation does not match its current physical owner: ${describeAgentDatabaseValidationMismatch(database, validation)}`,
      );
    }
    // Later requests can carry a successor receipt while this connection still owns the old one.
    this.retainedValidation ??= getNoxilAgentDatabaseValidation(database);
    // The open owner validates the schema once; runtime reads retain that admission.
    return finish(database);
  }

  private releaseBorrow(database: NoxilAgentReadOnlyDatabaseHandle): void {
    if (this.database !== database) {
      return;
    }
    this.borrowers--;
    if (this.borrowers === 0 && isPostgresSqlConnection(database.db)) {
      database.db.releaseIdleTransport();
    }
    if (
      this.cached &&
      this.borrowers === 0 &&
      this.database &&
      (!this.database.db.isOpen || this.database.db.isTransaction)
    ) {
      this.discardConnection();
    } else {
      this.touch();
    }
  }

  retain(options: NoxilAgentDatabaseOptions) {
    this.target?.assertSourceCurrent?.();
    const opened =
      this.database?.db.isOpen && this.database.db.isTransaction
        ? openNoxilAgentDatabaseReadOnly(options)
        : this.acquire(options);
    if (!opened.found) {
      return opened;
    }
    const { database } = opened;
    const shared = database === this.database;
    if (shared) {
      this.borrowers++;
    }
    return {
      found: true,
      database,
      claim: createNoxilAgentDatabaseClaim(database, () => {
        if (shared) {
          this.releaseBorrow(database);
        } else {
          database.close();
        }
      }),
    } as const;
  }

  read<T>(
    operation: (database: NoxilAgentReadOnlyDatabase) => T,
    options: NoxilAgentDatabaseOptions,
    behavior: NoxilAgentDatabaseReadOnlyBehavior = {},
  ): NoxilAgentDatabaseReadOnlyResult<T> {
    this.target?.assertSourceCurrent?.();
    const hold = this.snapshotHold;
    if (
      this.database?.db.isOpen &&
      this.database.db.isTransaction &&
      hold?.database !== this.database
    ) {
      return withFreshNoxilAgentDatabaseReadOnly(operation, options, behavior);
    }
    const opened = this.acquire(options);
    if (!opened.found) {
      return opened;
    }
    const { database } = opened;
    this.borrowers++;
    try {
      if (hold && hold.database !== database && isPostgresSqlConnection(database.db)) {
        // First read of the task, or admission replaced the held connection.
        this.endSnapshotHold(hold);
        hold.end = beginPostgresReadOnlyTransaction(database.db);
        hold.database = database;
        this.borrowers++;
      }
      return behavior.snapshot
        ? readNoxilAgentDatabaseSnapshot(database, operation)
        : runSqliteReadOperationSync(database.db, () =>
            readNoxilAgentDatabase(database, operation),
          );
    } catch (error) {
      if (hold?.database === database) {
        // A failed statement aborts the transaction; the next read opens a fresh snapshot.
        this.endSnapshotHold(hold);
      }
      if (this.cached && this.borrowers === 1) {
        this.discardConnection();
      }
      throw error;
    } finally {
      this.releaseBorrow(database);
    }
  }
}

function cachedScope(options: ReadTarget): NoxilAgentDatabaseReadOnlyScope {
  let scope = retainedScopes.paths.get(options.path);
  if (!scope) {
    scope = new NoxilAgentDatabaseReadOnlyScope(true);
    scope.run(options, () => {});
    retainedScopes.paths.set(options.path, scope);
  }
  return scope;
}

/** Committed worker receipts invalidate projections on retained readers without running SQL. */
export function invalidateNoxilAgentReadOnlyProjections(
  databaseIdentity: string,
  invalidate: (database: EngineConnection) => void,
): void {
  for (const scope of retainedScopes.active) {
    scope.invalidateProjection(databaseIdentity, invalidate);
  }
}

/** Writable admission retires an idle reader before opening the same physical file. */
export function closeIdleNoxilAgentDatabaseReadOnly(pathname: string): void {
  retainedScopes.paths.get(pathname)?.closeIfIdle();
}

export function retainCachedNoxilAgentDatabaseReadOnly(options: ReadTarget) {
  const scope = readOnlyScope.getStore();
  return (scope?.matches(options.agentId, options.path) ? scope : cachedScope(options)).retain(
    options,
  );
}

/** PostgreSQL reads through the caller's read scope share one snapshot until `operation` settles. */
export function runInScopedNoxilAgentReadSnapshot<T>(operation: () => Promise<T>): Promise<T> {
  return readOnlyScope.getStore()?.runInSnapshot(operation) ?? operation();
}

/** Reuse the caller's matching read scope, or this thread's idle-expiring reader. */
export function withScopedNoxilAgentDatabaseReadOnly<T>(
  operation: (database: NoxilAgentReadOnlyDatabase) => T,
  options: ReadTarget,
  behavior: NoxilAgentDatabaseReadOnlyBehavior = {},
): NoxilAgentDatabaseReadOnlyResult<T> {
  if (behavior.allowExtension) {
    return withFreshNoxilAgentDatabaseReadOnly(operation, options, behavior);
  }
  const scope = readOnlyScope.getStore();
  return (scope?.matches(options.agentId, options.path) ? scope : cachedScope(options)).read(
    operation,
    options,
    behavior,
  );
}
