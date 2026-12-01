import { existsSync } from "node:fs";
import { withEngineStoreAdmission } from "../infra/database-engine/admission-scope.js";
import { requireNativeDatabaseFile } from "../infra/database-engine/physical-facts.js";
import {
  assertStateDatabaseAccessAllowed,
  withStateDatabaseColdAdmission,
} from "../infra/gateway-state-owner.js";
import type { EngineConnection } from "../infra/sql-connection.js";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import {
  normalizeSqliteNonNegativeInteger,
  runWithSqliteBusyTimeout,
  setSqliteBusyTimeout,
  type SqliteLockFailureReporting,
} from "../infra/sqlite-busy-timeout.js";
import { createSqliteLifecycleAggregateError } from "../infra/sqlite-lifecycle-errors.js";
import { captureSqliteReaderOwner } from "../infra/sqlite-reader-lifecycle.js";
import { resolveSqliteInspectionSignal } from "../infra/sqlite-readonly-worker-context.js";
import {
  getAdmittedSqliteSchemaFacts,
  invalidateSqliteSchemaFacts,
} from "../infra/sqlite-schema-facts.js";
import {
  openSqliteReadOnlyDatabase,
  prepareArtifactPreservingSqliteRead,
} from "../infra/sqlite-snapshot-source.js";
import { assertTransactionUsable } from "../infra/sqlite-transaction.js";
import {
  StateSchemaMutationConflictError,
  withStateDatabaseSchemaMaintenance,
  withStateDatabaseSchemaMaintenanceAsync,
} from "../infra/state-database-maintenance.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { isArtifactPreservingStateRead } from "./artifact-preserving-state-reads.js";
import {
  getStateSchemaVersionAdmission,
  readPublishedStateSchemaVersion,
} from "./noxil-state-db-admission.js";
import {
  getNoxilDatabaseMaintenanceScope,
  observeNoxilDatabaseMaintenanceResource,
} from "./noxil-state-db-async-lifecycle.js";
import {
  closeNoxilStateDatabaseByPathAsync,
  noxilStateDatabaseCache as stateDbCache,
  recordNoxilStateDatabaseOpenFailure,
} from "./noxil-state-db-cache.js";
import {
  NOXIL_DATABASE_SCHEMA_DOCS_URL,
  NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  NOXIL_STATE_SCHEMA_VERSION,
  type NoxilStateDatabase,
  type NoxilStateDatabaseOptions,
  type StateWriteTransactionOptions,
} from "./noxil-state-db-contract.js";
import {
  repairDoctorStateSchema,
  repairDoctorStateSchemaAsync,
} from "./noxil-state-db-doctor-repair.js";
import { openDoctorStateSchemaReadAdmission } from "./noxil-state-db-doctor-schema.js";
import { assertStateFileSnapshotAllowed, isStatePostgres } from "./noxil-state-db-engine.js";
import { assertStateDatabaseSchemaAdmission } from "./noxil-state-db-existing-schema.js";
import { needsNoxilStateDatabaseSchemaRepair } from "./noxil-state-db-fast-path.js";
import {
  assertNoxilStateDatabaseForMaintenance,
  markCurrentStateSchemaVersion,
} from "./noxil-state-db-maintenance.js";
import {
  openUnpublishedStateDatabase,
  openUnpublishedStateDatabaseAsync,
  runStateOpenSteps,
  runStateOpenStepsAsync,
} from "./noxil-state-db-open.js";
import { ensureNoxilStatePermissions } from "./noxil-state-db-permissions.js";
import { readOnlyStateDatabase } from "./noxil-state-db-read-connection.js";
import { withExistingNoxilStateDatabaseReadOnly } from "./noxil-state-db-readonly.js";
import { repairStateSchema, repairStateSchemaAsync } from "./noxil-state-db-repair.js";
import {
  assertNoxilStateSchemaRepairAllowed,
  isExistingNoxilStateSchema,
  recordExistingNoxilStateSchemaDatabase,
} from "./noxil-state-db-schema-policy.js";
import { ensureNoxilStateRuntimeSchema as ensureSchema } from "./noxil-state-db-schema-runtime.js";
import {
  admitStateSchemaFacts,
  assertSupportedStateSchemaVersion,
  readStateSchemaContentVersion,
} from "./noxil-state-db-schema-version.js";
import {
  initializeNativeNoxilStateConnection,
  withNoxilStateStartupCheckpointConnection,
} from "./noxil-state-db-startup-checkpoint.js";
import { runManagedStateTransaction } from "./noxil-state-db-transaction.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";
import { assertNoxilStateWriteAllowedAtPath } from "./noxil-state-ownership-preflight.js";
import {
  assertNoxilStateWriteAllowed,
  isNoxilStateWriteContentionError,
} from "./noxil-state-ownership.js";
import { withPostgresSchemaAdmissionRetry } from "./noxil-state-postgres-admission.js";
import {
  readStateSchemaPublicationBlocker,
  type StateSchemaPublicationBlocker,
} from "./noxil-state-schema-publication.js";

export { registerNoxilStateDatabaseLifecycleListener } from "./noxil-state-db-cache.js";

export { NOXIL_DATABASE_SCHEMA_DOCS_URL, NOXIL_SQLITE_BUSY_TIMEOUT_MS };
export type {
  NoxilStateDatabase,
  NoxilStateDatabaseOptions,
  NoxilStateDatabaseSchemaMigration,
} from "./noxil-state-db-contract.js";
export { assertNoxilStateDatabaseForMaintenance } from "./noxil-state-db-maintenance.js";
export { ensureNoxilStatePermissions } from "./noxil-state-db-permissions.js";
export { detectNoxilStateDatabaseSchemaMigrations } from "./noxil-state-db-schema-discovery.js";

const deferredStateDatabases = new WeakSet<EngineConnection>();

type StateSchemaRepairResult = { changes: string[]; warnings: string[]; failure?: unknown };

export function repairNoxilStateDatabaseSchema(
  options: NoxilStateDatabaseOptions & {
    versionMigrationOnly?: boolean;
    integrityCheck?: "quick" | "full";
  } = {},
): StateSchemaRepairResult {
  if (isStatePostgres()) {
    openNoxilStateDatabase(options);
    return { changes: [], warnings: [] };
  }
  return repairDoctorStateSchema(options, options.versionMigrationOnly ? "version" : "doctor");
}

/** Explicit Doctor maintenance before config readers encounter a quarantined index. */
export async function repairNoxilStateDatabaseIndexesForDoctor(
  options: NoxilStateDatabaseOptions & { integrityCheck?: "quick" | "full" } = {},
): Promise<StateSchemaRepairResult> {
  if (isStatePostgres()) {
    await openNoxilStateDatabaseForDoctor(options);
    return { changes: [], warnings: [] };
  }
  return repairDoctorStateSchemaAsync(
    { ...options, integrityCheck: options.integrityCheck ?? "full" },
    "indexes",
  );
}

/** Repair known catalog damage and preserve orphan rows before Doctor backs up or loads state. */
export async function repairNoxilStateDatabaseReadabilityForDoctor(
  options: NoxilStateDatabaseOptions & { integrityCheck?: "quick" | "full" } = {},
): Promise<StateSchemaRepairResult> {
  if (isStatePostgres()) {
    await openNoxilStateDatabaseForDoctor(options);
    return { changes: [], warnings: [] };
  }
  return repairDoctorStateSchemaAsync(options, "readability");
}

/** Prepare schema and retire resources only when the admitted operation actually repairs it. */
export async function prepareNoxilStateDatabaseSchema(
  options: NoxilStateDatabaseOptions & {
    integrityCheck?: "quick" | "full";
    legacyCronDefaultStoreKey?: string;
  } = {},
  mode: "automatic" | "doctor-preparation" | "doctor" = "automatic",
): Promise<StateSchemaRepairResult> {
  if (isStatePostgres()) {
    await openNoxilStateDatabaseForDoctor(options);
    return { changes: [], warnings: [] };
  }
  const env = options.env ?? process.env;
  const pathname = resolveDatabasePath(options);
  assertNoxilStateSchemaRepairAllowed(pathname);
  if (!existsSync(pathname)) {
    return { changes: [], warnings: [] };
  }

  const scope = mode === "automatic" ? "automatic" : "doctor";
  await assertNoxilStateWriteAllowedAtPath({
    databasePath: pathname,
    env,
    recoverOrphanedSidecars: false,
    ...(scope === "doctor"
      ? { openStateSchemaReadAdmission: openDoctorStateSchemaReadAdmission }
      : {}),
  });
  let repairStarted = false;
  try {
    // Doctor repairs unless its read-only plan proves every condition the repair acts on
    // has nothing to do; an undecidable plan repairs, as before (#155446).
    // Only Doctor loads its plan; ordinary preparation keeps this module's import closure.
    let needsRepair =
      mode === "doctor" &&
      (
        await (
          await import("./noxil-state-db-doctor-repair-plan.js")
        ).planNoxilStateDatabaseDoctorRepair({ env, integrityCheck: options.integrityCheck })
      ).decision !== "none";
    if (mode === "doctor" && !needsRepair) {
      return { changes: [], warnings: [] };
    }
    if (mode === "doctor-preparation") {
      try {
        stateDbCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
      } catch {
        // The full repair must clear quarantine before dependent readers can proceed.
        needsRepair = true;
      }
    }
    if (
      !needsRepair &&
      !(await needsNoxilStateDatabaseSchemaRepair(pathname, scope, options.integrityCheck))
    ) {
      return { changes: [], warnings: [] };
    }
    repairStarted = true;
    // Retire prior writers and publish their native-close receipts before the
    // private repair handle validates its source and acquires exclusive custody.
    await closeNoxilStateDatabaseByPathAsync(pathname);
    const repairArgs: Parameters<typeof repairStateSchema> = [
      pathname,
      env,
      scope,
      options.integrityCheck,
      options.legacyCronDefaultStoreKey,
    ];
    return scope === "automatic"
      ? withStateDatabaseSchemaMaintenance({ databasePath: pathname }, () =>
          repairStateSchema(...repairArgs),
        )
      : await withStateDatabaseSchemaMaintenanceAsync({ databasePath: pathname }, () =>
          repairStateSchemaAsync(...repairArgs),
        );
  } finally {
    // Readiness checks borrow the live generation; only admitted repair retires it.
    if (repairStarted) {
      await closeNoxilStateDatabaseByPathAsync(pathname);
    }
  }
}

/** Bootstrap fresh/native-only state canonically before startup checkpoint access. */
export function withNoxilStateStartupMigrationCheckpointDatabase<T>(
  callback: (db: EngineConnection) => T,
  options: NoxilStateDatabaseOptions & {
    atomic?: boolean;
    sealOnClose?: boolean;
    singleStatement?: true;
  } = {},
): T {
  assertNoxilStateSchemaRepairAllowed(resolveDatabasePath(options));
  if (isStatePostgres()) {
    return withEngineStoreAdmission(() => {
      const database = openNoxilStateDatabase(options);
      try {
        return runNoxilStateWriteTransaction(({ db }) => callback(db), { ...options, database });
      } finally {
        if (options.sealOnClose) {
          stateDbCache.sealNoxilStateDatabaseByPath(database.path);
        }
      }
    });
  }
  const database = getNoxilStateDatabaseIfOpen(options);
  if (database && isPostgresSqlConnection(database.db)) {
    requireNativeDatabaseFile("postgres", "repair");
  }
  if (
    database &&
    getAdmittedSqliteSchemaFacts(database.db)?.userVersion === NOXIL_STATE_SCHEMA_VERSION
  ) {
    // Lease rows use the admitted owner; legacy/native bootstrap still needs its
    // separate integrity-proven connection before the full schema can be opened.
    const result = runNoxilStateWriteTransaction(
      ({ db }) => {
        if (isPostgresSqlConnection(db)) {
          requireNativeDatabaseFile("postgres", "repair");
        }
        return callback(db);
      },
      { env: options.env, path: database.path },
      {
        operationLabel: "state.startup-checkpoint.write",
        singleStatement: options.singleStatement,
      },
    );
    if (options.sealOnClose) {
      stateDbCache.sealNoxilStateDatabaseByPath(database.path);
    }
    return result;
  }
  return withNoxilStateStartupCheckpointConnection(callback, options, ensureSchema);
}

/** Complete native bootstrap without migrating mature shared state. */
export function initializeNativeNoxilStateDatabase(
  options: NoxilStateDatabaseOptions = {},
): void {
  if (isStatePostgres()) {
    requireNativeDatabaseFile("postgres", "repair");
  }
  initializeNativeNoxilStateConnection(options, (db, pathname, env, initialization) =>
    ensureSchema(db, pathname, env, initialization, NOXIL_SQLITE_BUSY_TIMEOUT_MS, true),
  );
}

export { openExistingNoxilStateDatabaseReadOnly } from "./noxil-state-db-read-connection.js";

type StateDatabaseOpenStep = {
  run(): NoxilStateDatabase;
  runAsync(): Promise<NoxilStateDatabase>;
};

function openNoxilStateDatabaseWithBusyTimeout(
  ...args: Parameters<typeof openStateDatabaseSteps>
): NoxilStateDatabase {
  return runStateOpenSteps(openStateDatabaseSteps(...args));
}

type DoctorStateDatabaseOpenOptions = NoxilStateDatabaseOptions & {
  clientCredentialMigrationFromVersion?: number;
};

/** Await initial capture before publishing the ordinary cached Doctor writer. */
export async function openNoxilStateDatabaseForDoctor(
  options: DoctorStateDatabaseOpenOptions = {},
): Promise<NoxilStateDatabase> {
  const signal = resolveSqliteInspectionSignal(getAsyncWorkSignal());
  await prepareArtifactPreservingSqliteRead(
    options.database?.path ?? resolveDatabasePath(options),
    signal,
  );
  return runStateOpenStepsAsync(openStateDatabaseSteps(options));
}

function* openStateDatabaseSteps(
  options: DoctorStateDatabaseOpenOptions = {},
  busyTimeoutMs = NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  lockFailureReporting: SqliteLockFailureReporting = "report",
  remainingColdAdmissionTimeout?: () => number,
): Generator<StateDatabaseOpenStep, NoxilStateDatabase, NoxilStateDatabase> {
  getNoxilDatabaseMaintenanceScope()?.assertAdmission();
  const env = options.env ?? process.env;
  const pathname = options.database?.path ?? resolveDatabasePath(options);
  if (isArtifactPreservingStateRead("agent", pathname)) {
    assertStateFileSnapshotAllowed();
    stateDbCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
    const db = openSqliteReadOnlyDatabase(pathname, { timeout: busyTimeoutMs });
    assertSupportedStateSchemaVersion(db, pathname);
    return readOnlyStateDatabase({ db, path: pathname }, () => {
      db.close();
      return true;
    });
  }
  const existingSchema = !options.database && isExistingNoxilStateSchema(pathname);
  const cached = options.database ?? stateDbCache.getCachedNoxilStateDatabase(pathname);
  if (cached && (options.database || cached.db.isOpen)) {
    if (!options.database) {
      // A refused cache borrow did not open or damage the database. Failure owners
      // publish their own retirement events; caller admission must not retire it.
      stateDbCache.assertNoxilStateDatabaseOpenAllowed(pathname);
    }
    assertStateDatabaseSchemaAdmission(cached);
    assertNoxilStateWriteAllowed({
      database: cached.db,
      databasePath: pathname,
      env,
      schemaReady: stateDbCache.isNoxilStateDatabaseSchemaReady(cached),
    });
    observeNoxilDatabaseMaintenanceResource(cached.db);
    if (options.database) {
      stateDbCache.touchStateDatabase(cached);
    } else if (!existingSchema && deferredStateDatabases.has(cached.db)) {
      reconcileNoxilStateSchemaPublication(options);
      if (
        getStateSchemaVersionAdmission(cached.db)?.userVersion === NOXIL_STATE_SCHEMA_VERSION
      ) {
        deferredStateDatabases.delete(cached.db);
      }
    }
    return cached;
  }
  let unpublished: NoxilStateDatabase | undefined;
  try {
    const open = <T>(
      remaining: () => number,
      acquire: (params: Parameters<typeof openUnpublishedStateDatabase>[0]) => T,
    ) => {
      getNoxilDatabaseMaintenanceScope()?.assertAdmission();
      stateDbCache.assertNoxilStateDatabaseOpenAllowed(pathname);
      stateDbCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
      if (cached) {
        // A closed handle can leave Kysely and WAL helpers cached.
        stateDbCache.closeStaleCachedNoxilStateDatabase(cached);
      }
      return acquire({
        pathname,
        env,
        busyTimeoutMs: remaining(),
        lockFailureReporting,
        existingSchema,
        initializationAgentPaths: options.initializationAgentPaths,
        clientCredentialMigrationFromVersion: options.clientCredentialMigrationFromVersion,
        ensureSchema: (database, initialization, credentialCustody) =>
          ensureSchema(
            database,
            pathname,
            env,
            initialization,
            remaining(),
            false,
            undefined,
            credentialCustody,
          ),
        recordOpenFailure: recordNoxilStateDatabaseOpenFailure,
      });
    };
    const acquire = <T>(read: (params: Parameters<typeof openUnpublishedStateDatabase>[0]) => T) =>
      remainingColdAdmissionTimeout
        ? open(remainingColdAdmissionTimeout, read)
        : withStateDatabaseColdAdmission({ databasePath: pathname, busyTimeoutMs }, (remaining) =>
            open(remaining, read),
          );
    unpublished = yield {
      run() {
        return acquire(openUnpublishedStateDatabase);
      },
      runAsync() {
        return acquire(openUnpublishedStateDatabaseAsync);
      },
    };
    resolveSqliteInspectionSignal(getAsyncWorkSignal())?.throwIfAborted();
    getNoxilDatabaseMaintenanceScope()?.assertAdmission();
    if (!isPostgresSqlConnection(unpublished.db)) {
      setSqliteBusyTimeout(unpublished.db, busyTimeoutMs);
    }
  } catch (error) {
    if (lockFailureReporting === "report" || !isNoxilStateWriteContentionError(error)) {
      stateDbCache.recordNoxilStateDatabaseLifecycleOpenError(pathname, error);
    }
    if (unpublished) {
      const errors = stateDbCache.closeUnpublishedNoxilStateDatabaseHandle(unpublished);
      if (errors.length > 0) {
        throw createSqliteLifecycleAggregateError(
          [error, ...errors],
          `Fresh Noxil state database open failed releasing access and closing its unpublished handle for ${pathname}.`,
          error,
        );
      }
    }
    throw error;
  }
  if (existingSchema) {
    recordExistingNoxilStateSchemaDatabase(unpublished.db, pathname);
  }
  const database = stateDbCache.publishNoxilStateDatabase(unpublished, env);
  try {
    if (
      !existingSchema &&
      readPublishedStateSchemaVersion(database.db) < NOXIL_STATE_SCHEMA_VERSION
    ) {
      deferredStateDatabases.add(database.db);
      reconcileNoxilStateSchemaPublication(options);
    }
    return database;
  } catch (error) {
    // Failed publication can retain this cached handle before the caller can
    // restore its temporary busy timeout. Ordinary later writes keep their policy.
    if (database.db.isOpen && !isPostgresSqlConnection(database.db)) {
      setSqliteBusyTimeout(database.db, NOXIL_SQLITE_BUSY_TIMEOUT_MS);
    }
    throw error;
  }
}

export function openNoxilStateDatabase(
  options: NoxilStateDatabaseOptions = {},
): NoxilStateDatabase {
  return openNoxilStateDatabaseWithBusyTimeout(options);
}

/** The Gateway watcher also publishes without requiring a new physical database open. */
export function reconcileNoxilStateSchemaPublication(
  options: NoxilStateDatabaseOptions = {},
): StateSchemaPublicationBlocker | undefined {
  if (isExistingNoxilStateSchema(options.database?.path ?? resolveDatabasePath(options))) {
    return undefined;
  }
  const pending = withExistingNoxilStateDatabaseReadOnly(({ db }) => {
    if (
      readPublishedStateSchemaVersion(db) >= NOXIL_STATE_SCHEMA_VERSION ||
      readStateSchemaContentVersion(db) < NOXIL_STATE_SCHEMA_VERSION
    ) {
      return undefined;
    }
    if (isPostgresSqlConnection(db)) {
      requireNativeDatabaseFile("postgres", "repair");
    }
    return { blocker: readStateSchemaPublicationBlocker(db) };
  }, options);
  if (!pending || pending.blocker) {
    return pending?.blocker;
  }
  const pathname = resolveDatabasePath(options);
  try {
    return withStateDatabaseSchemaMaintenance({ databasePath: pathname }, () =>
      runNoxilStateWriteTransaction(
        ({ db }) => {
          if (isPostgresSqlConnection(db)) {
            requireNativeDatabaseFile("postgres", "repair");
          }
          // The advisory read may race a new update. Re-read every driver under the write lock.
          const blocker = readStateSchemaPublicationBlocker(db);
          if (blocker) {
            return blocker;
          }
          assertNoxilStateDatabaseForMaintenance(db, { pathname });
          markCurrentStateSchemaVersion(db);
          return undefined;
        },
        options,
        { operationLabel: "state.schema.publish" },
      ),
    );
  } catch (error) {
    // Current content is ready for readers; a live Gateway owns optional publication.
    if (error instanceof StateSchemaMutationConflictError) {
      return undefined;
    }
    throw error;
  }
}

/** Run one operation through the shared owner without waiting synchronously on SQLite locks. */
export function runWithNoxilStateBusyTimeout<T>(
  operation: (database: NoxilStateDatabase) => T,
  options: NoxilStateDatabaseOptions,
  busyTimeoutMs: number,
): T {
  if (
    isArtifactPreservingStateRead("agent", options.database?.path ?? resolveDatabasePath(options))
  ) {
    return operation(openNoxilStateDatabaseWithBusyTimeout(options, busyTimeoutMs));
  }
  getNoxilDatabaseMaintenanceScope()?.assertAdmission();
  const normalizedTimeoutMs = normalizeSqliteNonNegativeInteger(busyTimeoutMs, "busyTimeoutMs");
  const existing = options.database ?? getNoxilStateDatabaseIfOpen(options);
  if (existing) {
    assertStateDatabaseSchemaAdmission(existing);
    const execute = () => {
      observeNoxilDatabaseMaintenanceResource(existing.db);
      stateDbCache.touchStateDatabase(existing);
      return operation(existing);
    };
    if (isPostgresSqlConnection(existing.db)) {
      return execute();
    }
    return runWithSqliteBusyTimeout(existing.db, normalizedTimeoutMs, execute, {
      lockFailureReporting: "suppress",
    });
  }
  const opened = openNoxilStateDatabaseWithBusyTimeout(options, normalizedTimeoutMs, "suppress");
  try {
    if (isPostgresSqlConnection(opened.db)) {
      return operation(opened);
    }
    return runWithSqliteBusyTimeout(opened.db, normalizedTimeoutMs, () => operation(opened), {
      lockFailureReporting: "suppress",
    });
  } finally {
    if (opened.db.isOpen && !isPostgresSqlConnection(opened.db)) {
      setSqliteBusyTimeout(opened.db, NOXIL_SQLITE_BUSY_TIMEOUT_MS);
    }
  }
}

/** Run an admitted shared-state write; complete single statements may use autocommit. */
export function runNoxilStateWriteTransaction<T>(
  operation: (database: NoxilStateDatabase) => T,
  options: NoxilStateDatabaseOptions = {},
  transactionOptions: StateWriteTransactionOptions = {},
): T {
  if (
    isArtifactPreservingStateRead("agent", options.database?.path ?? resolveDatabasePath(options))
  ) {
    throw new Error("Programming error: shared-state write during artifact-preserving inspection.");
  }
  getNoxilDatabaseMaintenanceScope()?.assertAdmission();
  const existing = options.database ?? getNoxilStateDatabaseIfOpen(options);
  if (existing) {
    isExistingNoxilStateSchema(existing.path, existing.db);
    if (options.database) {
      assertStateDatabaseAccessAllowed(existing.path);
    }
  }
  let database = existing;
  let callbackEntered = false;
  let committed: { database: NoxilStateDatabase; value: T };
  const execute = (remaining?: () => number) => {
    // A supplied writer is already selected; its authoritative rows are read after BEGIN.
    const acquired =
      database ??
      openNoxilStateDatabaseWithBusyTimeout(
        options,
        NOXIL_SQLITE_BUSY_TIMEOUT_MS,
        "report",
        remaining,
      );
    database = acquired;
    const write = () =>
      runManagedStateTransaction(
        acquired.db,
        () => {
          if (isPostgresSqlConnection(acquired.db)) {
            admitStateSchemaFacts(acquired.db, acquired.path);
          }
          assertStateDatabaseSchemaAdmission(acquired);
          // Recheck cached-path admission after a cold-open contention retry.
          if (!options.database) {
            getNoxilStateDatabaseIfOpen(options);
          }
          assertNoxilStateWriteAllowed({
            database: acquired.db,
            databasePath: acquired.path,
            env: options.env ?? process.env,
            schemaReady: stateDbCache.isNoxilStateDatabaseSchemaReady(acquired),
          });
          observeNoxilDatabaseMaintenanceResource(acquired.db);
          if (options.database) {
            stateDbCache.touchStateDatabase(acquired);
          }
          callbackEntered = true;
          return operation(acquired);
        },
        {
          databaseLabel: acquired.path,
          ...transactionOptions,
          ...(remaining ? { busyTimeoutMs: remaining() } : {}),
          operationLabel:
            transactionOptions.operationLabel ??
            captureSqliteReaderOwner()?.operation ??
            "state.write",
        },
      );
    // Replay only admission failures before caller work, after a completed rollback.
    const value = isPostgresSqlConnection(acquired.db)
      ? withPostgresSchemaAdmissionRetry(acquired.db, write, () => !callbackEntered)
      : write();
    return { database: acquired, value };
  };
  try {
    committed = existing
      ? execute()
      : withStateDatabaseColdAdmission(
          {
            databasePath: resolveDatabasePath(options),
            busyTimeoutMs: transactionOptions.busyTimeoutMs ?? NOXIL_SQLITE_BUSY_TIMEOUT_MS,
            canRetry() {
              if (
                callbackEntered ||
                (database && (!database.db.isOpen || database.db.isTransaction))
              ) {
                return false;
              }
              if (database) {
                assertTransactionUsable(database.db);
                // A schema owner interrupted first admission. Reopen after it settles;
                // the schema admitted before the wait no longer describes that handoff.
                if (!isPostgresSqlConnection(database.db)) {
                  invalidateSqliteSchemaFacts(database.db);
                }
                stateDbCache.closeNoxilStateDatabaseByPath(database.path);
                database = undefined;
              }
              return true;
            },
          },
          execute,
        );
  } catch (error) {
    if (database) {
      stateDbCache.evictNoxilStateDatabaseAfterCorruption(database, error);
    }
    throw error;
  }
  try {
    if (!isExistingNoxilStateSchema(committed.database.path, committed.database.db)) {
      ensureNoxilStatePermissions(committed.database.path, options.env ?? process.env);
    }
  } catch {
    // The write already committed; permission hardening is best-effort here so
    // callers never retry an operation that is durable in SQLite.
  }
  return committed.value;
}

/**
 * Return a shared state handle this process already holds open, if any.
 *
 * Read-only callers use this to avoid opening a connection per call; it never
 * creates, repairs, or registers a handle.
 */
function getNoxilStateDatabaseIfOpen(
  options: NoxilStateDatabaseOptions = {},
): NoxilStateDatabase | undefined {
  const pathname = resolveDatabasePath(options);
  isExistingNoxilStateSchema(pathname);
  const cached = stateDbCache.getCachedNoxilStateDatabase(pathname);
  if (cached?.db.isOpen) {
    isExistingNoxilStateSchema(cached.path, cached.db);
  }
  return cached?.db.isOpen ? cached : undefined;
}

export {
  clearNoxilStateDatabaseOpenFailure,
  closeNoxilStateDatabaseByPathAsync,
  closeNoxilStateDatabase,
  closeNoxilStateDatabaseAsync,
  isNoxilStateDatabaseOpen,
  closeNoxilStateDatabaseForTest,
} from "./noxil-state-db-cache.js";
