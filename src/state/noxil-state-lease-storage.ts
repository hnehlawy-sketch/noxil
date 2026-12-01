import { setTimeout as sleep } from "node:timers/promises";
import { computeBackoff } from "../infra/backoff.js";
import { withEngineStoreAdmission } from "../infra/database-engine/admission-scope.js";
import { isStateDatabaseMaintenanceContention } from "../infra/gateway-state-owner-record.js";
import { captureStateDatabaseAccess } from "../infra/gateway-state-owner.js";
import { isPostgresSqlConnection, type EngineConnection } from "../infra/sql-connection.js";
import { prepareSqliteDatabaseScopedWriteRevisionForPath } from "../infra/sqlite-database-admission.js";
import { isSqliteLockError } from "../infra/sqlite-error-diagnostics.js";
import { extractSqliteTableSchema } from "../infra/sqlite-schema-sql.js";
import type { SqliteTransactionOptions } from "../infra/sqlite-transaction.js";
import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import { retainNoxilStateDatabaseForIdle } from "./noxil-state-db-cache.js";
import {
  NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  type NoxilStateDatabase,
} from "./noxil-state-db-contract.js";
import { isStatePostgres } from "./noxil-state-db-engine.js";
import { runExistingNoxilStateWriteTransaction } from "./noxil-state-db-existing-write.js";
import { withNoxilStateDatabaseReadOnly } from "./noxil-state-db-readonly.js";
import {
  openNoxilStateDatabase,
  runNoxilStateWriteTransaction,
  runWithNoxilStateBusyTimeout,
  type NoxilStateDatabaseOptions,
} from "./noxil-state-db.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";
import {
  createNoxilStateLeaseLostError,
  toNoxilStateLeaseVerificationError,
} from "./noxil-state-lease-error.js";
import {
  LEASE_CONTENTION_RETRY_MS,
  LEASE_CONTENTION_RETRY_TIMEOUT_MS,
} from "./noxil-state-lease-heartbeat-shared.js";
import {
  readNoxilStateLeaseExpiry,
  readNoxilStateLeaseLoss,
  releaseNoxilStateLeaseInTransaction,
  renewNoxilStateLeaseInTransaction,
  stateLeaseWriteScope,
} from "./noxil-state-lease-store.js";
import type { NoxilStateLeaseIdentity } from "./noxil-state-lease.types.js";
import { getNoxilDatabaseMaintenanceScope } from "./noxil-state-maintenance-context.js";
import { NOXIL_STATE_SCHEMA_SQL } from "./noxil-state-schema.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";

export type NoxilStateLeaseNativeSource = {
  context: NoxilStateWorkerContext;
  identity: DatabasePathIdentity;
  database?: NoxilStateDatabase;
};

export type NoxilStateLeaseDatabase = {
  scope: "shared";
  options?: NoxilStateDatabaseOptions;
  /** Storage compatibility only, never authority. Acquisition still claims the real lease. */
  schemaPolicy?: "existing";
};
const leaseSchema = ["schema_meta", "state_leases"]
  .map((table) =>
    extractSqliteTableSchema(NOXIL_STATE_SCHEMA_SQL, table, {
      endMarker: ") STRICT;",
      errorMessage: "Existing lease schema is unavailable.",
    }),
  )
  .join("\n");

export function prepareLeaseDatabase(database: NoxilStateLeaseDatabase): void {
  if (database.schemaPolicy !== "existing") {
    runWithNoxilStateBusyTimeout(() => undefined, database.options ?? {}, 0);
  }
}

export function resolveLeaseDatabasePath(database: NoxilStateLeaseDatabase): string {
  return database.schemaPolicy === "existing"
    ? resolveDatabasePath(database.options)
    : openNoxilStateDatabase(database.options).path;
}
function readLeaseDatabase<T>(
  database: NoxilStateLeaseDatabase,
  operation: (db: EngineConnection) => T,
): T {
  return database.schemaPolicy === "existing"
    ? withNoxilStateDatabaseReadOnly(({ db }) => operation(db), database.options)
    : operation(openNoxilStateDatabase(database.options).db);
}

export function withLeaseWriteTransaction<T>(
  database: NoxilStateLeaseDatabase,
  operationLabel: string,
  operation: (db: EngineConnection) => T,
  busyTimeoutMs = 0,
  singleStatement?: true,
): T {
  const transactionOptions = {
    operationLabel,
    busyTimeoutMs,
    beginLockFailureReporting: busyTimeoutMs === 0 ? "suppress" : undefined,
  } satisfies SqliteTransactionOptions;
  if (database.schemaPolicy === "existing") {
    return runExistingNoxilStateWriteTransaction(
      ({ db }) => operation(db),
      database.options ?? {},
      { ...transactionOptions, schemaSql: leaseSchema },
    );
  }
  // Native renewal and release are lock primitives; their callers remain outside admission.
  return withEngineStoreAdmission(() => {
    const stateDatabase = database.options?.database ?? openNoxilStateDatabase(database.options);
    return runNoxilStateWriteTransaction(
      ({ db }) => operation(db),
      { ...database.options, database: stateDatabase },
      {
        ...transactionOptions,
        singleStatement:
          singleStatement && !isPostgresSqlConnection(stateDatabase.db) ? true : undefined,
      },
    );
  });
}

export const STATE_LEASE_WRITE_BACKOFF = {
  initialMs: LEASE_CONTENTION_RETRY_MS,
  maxMs: 250,
  factor: 1.5,
  jitter: 0.25,
} as const;

export type NoxilStateLeaseOwnerIdentity = NoxilStateLeaseIdentity &
  Parameters<typeof createNoxilStateLeaseLostError>[0] & { leaseLabel: string };

export function createNoxilStateLeaseLostErrorFromDatabase(
  identity: NoxilStateLeaseOwnerIdentity,
  database: NoxilStateLeaseDatabase,
  cause?: unknown,
) {
  let loss;
  try {
    loss = readLeaseDatabase(database, (db) => readNoxilStateLeaseLoss(db, identity));
  } catch {
    // Expiry still fences the owner if storage or admission is unavailable.
  }
  return createNoxilStateLeaseLostError(identity, cause, loss);
}

export function renewNoxilStateLease(
  params: NoxilStateLeaseOwnerIdentity & {
    database: NoxilStateLeaseDatabase;
    operationLabel: string;
    leaseMs: number;
  },
): number {
  return withLeaseWriteTransaction(
    params.database,
    params.operationLabel === "state.lease" ? "state.lease.renew" : params.operationLabel,
    (db) => {
      const expiresAt = renewNoxilStateLeaseInTransaction(db, params, params.leaseMs);
      if (expiresAt === undefined) {
        throw createNoxilStateLeaseLostError(
          params,
          undefined,
          readNoxilStateLeaseLoss(db, params),
        );
      }
      return expiresAt;
    },
  );
}

export function renewNoxilStateLeaseForHandoff(
  params: Parameters<typeof renewNoxilStateLease>[0],
): number {
  try {
    return renewNoxilStateLease(params);
  } catch (error) {
    if (!isSqliteLockError(error)) {
      throw error;
    }
    return verifyNoxilStateLeaseOwnership(params);
  }
}

function assertNoxilStateLeaseOwnedInDatabase(
  database: EngineConnection,
  params: NoxilStateLeaseOwnerIdentity,
): number {
  const expiresAt = readNoxilStateLeaseExpiry(database, params);
  if (expiresAt === undefined) {
    throw createNoxilStateLeaseLostError(
      params,
      undefined,
      readNoxilStateLeaseLoss(database, params),
    );
  }
  return expiresAt;
}

export function verifyNoxilStateLeaseOwnership(
  params: NoxilStateLeaseOwnerIdentity & {
    database?: NoxilStateLeaseDatabase;
    transaction?: EngineConnection;
  },
): number {
  try {
    if (params.transaction) {
      return assertNoxilStateLeaseOwnedInDatabase(params.transaction, params);
    }
    const database = params.database;
    if (!database) {
      throw new Error("state lease ownership check requires a database");
    }
    const read = () =>
      readLeaseDatabase(database, (db) => assertNoxilStateLeaseOwnedInDatabase(db, params));
    const maintenance = getNoxilDatabaseMaintenanceScope();
    if (isStatePostgres() && maintenance?.ownsSchemaMaintenance) {
      // Doctor's synchronous lease check remains inside its admitted maintenance lifetime.
      maintenance.assertAdmission();
    }
    // Admit only the synchronous lease check; protected operations retain their own SQL boundary.
    return withEngineStoreAdmission(read);
  } catch (error) {
    throw toNoxilStateLeaseVerificationError(params, error);
  }
}

/** Only a live Gateway's retained handle can reuse its complete in-process writer epochs. */
export async function prepareNoxilStateLeaseVerification(
  native: NoxilStateLeaseNativeSource | undefined,
  identity: NoxilStateLeaseOwnerIdentity,
) {
  const opened = native?.database;
  // Existing-schema acquisition has no retained handle; maintenance keeps durable checks.
  if (!native || !opened || native.context.maintenanceScope || isPostgresSqlConnection(opened.db)) {
    return undefined;
  }
  const database = opened.db;
  const releaseIdle = retainNoxilStateDatabaseForIdle(opened);
  let retained = false;
  try {
    const source = native.context;
    const access = await captureStateDatabaseAccess(source.admission.databasePath);
    const owner = access.processOwner;
    if (owner?.role !== "gateway") {
      return undefined;
    }
    const assertAccess = await access.prepareAccess();
    const revision = prepareSqliteDatabaseScopedWriteRevisionForPath(
      source.admission.databasePath,
      [stateLeaseWriteScope(identity)],
    );
    if (!revision) {
      return undefined;
    }
    let epoch: number | undefined;
    let expiresAt = 0;
    retained = true;
    return {
      verify() {
        source.admission.assertCurrent();
        owner.assertCurrent();
        assertAccess();
        const before = !database.isOpen || database.isTransaction ? undefined : revision.read();
        // Read the epoch before expiry: a settled renewal can extend this same grant.
        if (before !== undefined && before === epoch && Date.now() < expiresAt) {
          return;
        }
        epoch = undefined;
        const verifiedExpiry = verifyNoxilStateLeaseOwnership({
          ...identity,
          transaction: database,
        });
        if (before !== undefined && before === revision.read()) {
          epoch = before;
          expiresAt = verifiedExpiry;
        }
      },
      release() {
        try {
          revision.release();
        } finally {
          releaseIdle();
        }
      },
    };
  } finally {
    if (!retained) {
      releaseIdle();
    }
  }
}

export function releaseNoxilStateLease(
  params: NoxilStateLeaseOwnerIdentity & {
    database: NoxilStateLeaseDatabase;
    operationLabel: string;
  },
): void {
  withLeaseWriteTransaction(
    params.database,
    params.operationLabel === "state.lease" ? "state.lease.release" : params.operationLabel,
    (db) => releaseNoxilStateLeaseInTransaction(db, params),
    0,
    true,
  );
}

export async function releaseNoxilStateLeaseBestEffort(
  params: Parameters<typeof releaseNoxilStateLease>[0],
  execute?: () => Promise<void>,
): Promise<void> {
  const startedAt = performance.now();
  let attempt = 0;
  while (true) {
    try {
      if (execute) {
        await execute();
      } else {
        releaseNoxilStateLease(params);
      }
      return;
    } catch (error) {
      const now = performance.now();
      const lockContention = isSqliteLockError(error);
      // A writer's transaction settles within the busy timeout every shared-state writer
      // waits for; giving up sooner reports finished work as failed (#197083).
      const deadline =
        startedAt +
        (lockContention ? NOXIL_SQLITE_BUSY_TIMEOUT_MS : LEASE_CONTENTION_RETRY_TIMEOUT_MS);
      if ((!lockContention && !isStateDatabaseMaintenanceContention(error)) || now >= deadline) {
        if (execute || isStateDatabaseMaintenanceContention(error)) {
          // Startup can fail before worker cleanup is available. Preserve maintenance
          // refusal so the resource owner retries this exact lease after custody ends.
          throw error;
        }
        return;
      }
      attempt += 1;
      // Cleanup outlives caller scheduling; native timers let competing writers settle.
      await sleep(Math.min(deadline - now, computeBackoff(STATE_LEASE_WRITE_BACKOFF, attempt)));
    }
  }
}
