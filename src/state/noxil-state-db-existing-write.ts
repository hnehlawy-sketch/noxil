import { createHash } from "node:crypto";
import fs from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { withEngineStoreAdmission } from "../infra/database-engine/admission-scope.js";
import { clearNodeSqliteKyselyCacheForDatabase } from "../infra/kysely-sync-cache-state.js";
import type { EngineConnection } from "../infra/sql-connection.js";
import { setSqliteBusyTimeout } from "../infra/sqlite-busy-timeout.js";
import {
  assertSqliteIntegrity,
  SqliteRepairableForeignKeyError,
} from "../infra/sqlite-integrity.js";
import { assertNoActiveSqliteReaders } from "../infra/sqlite-reader-lifecycle.js";
import {
  assertSqliteSchemaContains,
  getCanonicalSqliteNamedIndexNames,
  getCanonicalSqliteTableNames,
  type SqliteSchemaCompatibility,
} from "../infra/sqlite-schema-contract.js";
import { createSqliteSchemaEnsurer } from "../infra/sqlite-schema-ensure.js";
import { admitSqliteSchema } from "../infra/sqlite-schema-facts.js";
import {
  assertTransactionUsable,
  type SqliteTransactionOptions,
} from "../infra/sqlite-transaction.js";
import { withStateDatabaseSchemaMaintenance } from "../infra/state-database-maintenance.js";
import { runUpdateSqliteMigration } from "../infra/update-doctor-migration-context.js";
import {
  adoptPeerPublishedStateSchemaVersion,
  createStateSchemaAdmission,
} from "./noxil-state-db-admission.js";
import { noxilStateDatabaseCache } from "./noxil-state-db-cache.js";
import {
  NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  NOXIL_STATE_SCHEMA_VERSION,
  type NoxilStateDatabaseOptions,
} from "./noxil-state-db-contract.js";
import {
  ensureStatePostgresFragment,
  isStatePostgres,
  openExistingStatePostgresConnection,
} from "./noxil-state-db-engine.js";
import { assertExistingNoxilStateRuntimeSchema } from "./noxil-state-db-existing-schema.js";
import { openTrackedStateDatabase, closeTrackedStateDatabase } from "./noxil-state-db-handle.js";
import { assertStateDatabaseIntegrityOnce } from "./noxil-state-db-integrity-admission.js";
import { assertNoxilStateDatabaseOwner } from "./noxil-state-db-maintenance.js";
import {
  assertNoxilStateSchemaRepairAllowed,
  isExistingNoxilStateSchema,
} from "./noxil-state-db-schema-policy.js";
import {
  admitStateSchemaFacts,
  requireStatePostgresPhysicalFacts,
  assertSupportedStateSchemaVersion,
} from "./noxil-state-db-schema-version.js";
import { recoverOrphanTaskDeliveryRows } from "./noxil-state-db-task-delivery-recovery.js";
import { runManagedStateTransaction } from "./noxil-state-db-transaction.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";
import { assertNoxilStateWriteAllowed } from "./noxil-state-ownership.js";
import { withPostgresSchemaAdmissionRetry } from "./noxil-state-postgres-admission.js";

type ExistingWriteOptions = NoxilStateDatabaseOptions & { busyTimeoutMs?: number };
type ExistingWriteContract = Pick<SqliteTransactionOptions, "beginLockFailureReporting"> & {
  schemaSql: string;
  schemaCompatibility?: SqliteSchemaCompatibility;
  operationLabel: string;
  busyTimeoutMs?: number;
  integrityCheck?: "quick" | "full";
};
type OneShotWriteContract = ExistingWriteContract & {
  /** Attribute updater bookkeeping without admitting a later writer to this source. */
  attributeUpdateWrite?: true;
  initializeAdditiveSchema?: boolean;
  recoverTaskDeliveryOrphans?: true;
};
type ExistingWriteOperation<T> = (database: {
  db: EngineConnection;
  path: string;
  recoveryChanges: string[];
}) => T;

export type ExistingNoxilStateWriter = ReturnType<typeof createExistingNoxilStateWriter>;

function assertExistingNoxilStateSchemaMetadata(
  db: DatabaseSync,
  pathname: string,
  version: number,
): number {
  const metadata = assertNoxilStateDatabaseOwner(db, { pathname });
  if (version >= 1 && metadata?.schema_version === version) {
    return version;
  }
  // Facts admitted before BEGIN can predate a peer's publication this transaction now sees.
  if (version >= 1 && adoptPeerPublishedStateSchemaVersion(db, metadata)) {
    return NOXIL_STATE_SCHEMA_VERSION;
  }
  throw new Error("Existing-state schema metadata is inconsistent.");
}

/** Validate only the stable storage subset used by an existing-schema owner.
 * This read neither repairs nor grants write authority; callers retain their
 * actual handle, generation, lease and publication checks. */
function assertExistingNoxilStateSchema(
  db: DatabaseSync,
  pathname: string,
  schemaSql: string | undefined,
  compatibility?: SqliteSchemaCompatibility,
  integrityCheck: "quick" | "full" = "full",
): number {
  const version = assertExistingNoxilStateSchemaMetadata(
    db,
    pathname,
    assertSupportedStateSchemaVersion(db, pathname),
  );
  if (integrityCheck === "quick") {
    assertSqliteIntegrity(db, pathname, {
      check: "quick",
      tables: schemaSql === undefined ? undefined : getCanonicalSqliteTableNames(schemaSql),
    });
  } else {
    assertStateDatabaseIntegrityOnce(db, pathname);
  }
  if (schemaSql !== undefined) {
    assertSqliteSchemaContains(db, pathname, schemaSql, compatibility);
  }
  return version;
}

/** A synchronous write to an already-compatible, caller-owned schema subset.
 * No database bootstrap, schema repair, journal-mode setup, cached publication or WAL timer.
 * First-use owners may install their declared additive tables; existing objects
 * must already match. This never opens or migrates the full runtime schema.
 * The admitted native connection owns transaction serialization.
 */
export function runExistingNoxilStateWriteTransaction<T>(
  operation: ExistingWriteOperation<T>,
  options: NoxilStateDatabaseOptions,
  contract: OneShotWriteContract,
): T {
  const prepared = prepareExistingNoxilStateWriter(options, contract);
  const write = () => {
    const writer = createExistingNoxilStateWriter(prepared, contract);
    try {
      return writer.run(operation, options);
    } finally {
      writer.close();
    }
  };
  return contract.recoverTaskDeliveryOrphans
    ? withStateDatabaseSchemaMaintenance({ databasePath: prepared.pathname }, write)
    : write();
}

/** Retain the admitted subset connection without bootstrapping the runtime schema. */
export function openExistingNoxilStateWriter(
  options: NoxilStateDatabaseOptions,
  contract: ExistingWriteContract,
): ExistingNoxilStateWriter {
  return createExistingNoxilStateWriter(
    prepareExistingNoxilStateWriter(options, contract),
    contract,
  );
}

function prepareExistingNoxilStateWriter(
  options: NoxilStateDatabaseOptions,
  contract: OneShotWriteContract,
) {
  if (options.database || options.readOnly) {
    throw new Error("Existing-state writes require their own tracked writable connection.");
  }
  const env = options.env ?? process.env;
  const pathname = resolveDatabasePath({ path: options.path, env });
  isExistingNoxilStateSchema(pathname);
  if (contract.recoverTaskDeliveryOrphans) {
    assertNoxilStateSchemaRepairAllowed(pathname);
  }
  const original = fs.lstatSync(pathname);
  if (!original.isFile()) {
    throw new Error("Existing-state write requires a regular database file.");
  }
  return { env, pathname, original };
}

function createExistingNoxilStateWriter(
  { env, pathname, original }: ReturnType<typeof prepareExistingNoxilStateWriter>,
  contract: OneShotWriteContract,
) {
  const assertSameFile = () => {
    const current = fs.lstatSync(pathname);
    if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino) {
      throw new Error("Existing-state database generation changed.");
    }
  };
  assertSameFile();
  noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
  if (isStatePostgres()) {
    return createExistingPostgresStateWriter(pathname, contract, assertSameFile);
  }
  const db = openTrackedStateDatabase(pathname, {
    existingOnly: true,
    // Match Doctor: inbound dependents must fail validation, never cascade away.
    ...(contract.recoverTaskDeliveryOrphans ? { enableForeignKeyConstraints: false } : {}),
  });
  const admission = createStateSchemaAdmission(
    `state.subset:${createHash("sha256")
      .update(
        JSON.stringify([contract.schemaSql, contract.schemaCompatibility, contract.integrityCheck]),
      )
      .digest("hex")}`,
    (value) => (typeof value === "number" ? value : undefined),
    contract.integrityCheck === undefined ? "process" : undefined,
  );
  const ensureAdditiveSchema = contract.initializeAdditiveSchema
    ? createSqliteSchemaEnsurer(() => contract.schemaSql, {
        tables: getCanonicalSqliteTableNames(contract.schemaSql),
        indexes: getCanonicalSqliteNamedIndexNames(contract.schemaSql),
      })
    : undefined;
  let closed = false;
  const close = () => {
    closed = true;
    clearNodeSqliteKyselyCacheForDatabase(db);
    closeTrackedStateDatabase(db);
  };
  return {
    run<T>(operation: ExistingWriteOperation<T>, currentOptions: ExistingWriteOptions) {
      if (closed || !db.isOpen) {
        throw new Error("Existing-state writer is closed.");
      }
      if (currentOptions.database || currentOptions.readOnly) {
        throw new Error("Existing-state writes require their own tracked writable connection.");
      }
      const currentEnv = currentOptions.env ?? process.env;
      if (resolveDatabasePath({ path: currentOptions.path, env: currentEnv }) !== pathname) {
        throw new Error("Existing-state writer cannot change its database path.");
      }
      assertSameFile();
      const existingSchema = isExistingNoxilStateSchema(pathname);
      const busyTimeoutMs =
        currentOptions.busyTimeoutMs ?? contract.busyTimeoutMs ?? NOXIL_SQLITE_BUSY_TIMEOUT_MS;
      setSqliteBusyTimeout(db, busyTimeoutMs);
      admitStateSchemaFacts(db, pathname);
      // Cold bookkeeping must not reserve the live writer during a whole-file scan.
      // Explicit maintenance/recovery keeps its transaction-local validation below.
      if (!contract.recoverTaskDeliveryOrphans && contract.integrityCheck === undefined) {
        assertStateDatabaseIntegrityOnce(db, pathname);
      }
      const write = () =>
        runManagedStateTransaction(
          db,
          () => {
            assertSameFile();
            assertNoxilStateWriteAllowed({
              database: db,
              databasePath: pathname,
              env: currentEnv,
            });
            const priorVersion = admission.get(db);
            const needsAdmission = priorVersion === undefined;
            if (existingSchema) {
              assertExistingNoxilStateRuntimeSchema(db, pathname);
            }
            const validate = () =>
              assertExistingNoxilStateSchema(
                db,
                pathname,
                needsAdmission && contract.initializeAdditiveSchema
                  ? undefined
                  : contract.schemaSql,
                contract.schemaCompatibility,
                contract.integrityCheck,
              );
            let version: number;
            let recoveryChanges: string[] = [];
            if (contract.recoverTaskDeliveryOrphans) {
              // Requested recovery is work, not a cached schema-admission fact.
              try {
                validate();
              } catch (error) {
                if (!(error instanceof SqliteRepairableForeignKeyError)) {
                  throw error;
                }
              }
              recoveryChanges = recoverOrphanTaskDeliveryRows(db, pathname);
              version = validate();
            } else {
              version = priorVersion ?? validate();
            }
            if (needsAdmission && contract.initializeAdditiveSchema) {
              // Validate present objects before first use: CREATE IF NOT EXISTS
              // must not hide drift or repair an incomplete existing table.
              assertSqliteSchemaContains(db, pathname, contract.schemaSql, {
                ...contract.schemaCompatibility,
                allowedMissingTables: getCanonicalSqliteTableNames(contract.schemaSql),
              });
              admitSqliteSchema(db);
              ensureAdditiveSchema?.(db);
              assertSqliteSchemaContains(
                db,
                pathname,
                contract.schemaSql,
                contract.schemaCompatibility,
              );
            }
            if (needsAdmission) {
              admitSqliteSchema(db);
              admission.publish(db, version);
            }
            // Internal callers own their declared schema and only mutate its rows here.
            const value = operation({ db, path: pathname, recoveryChanges });
            assertSameFile();
            if (contract.recoverTaskDeliveryOrphans) {
              assertSqliteIntegrity(db, pathname);
            }
            return value;
          },
          {
            beginLockFailureReporting: contract.beginLockFailureReporting,
            busyTimeoutMs,
            databaseLabel: pathname,
            operationLabel: contract.operationLabel,
          },
        );
      return contract.attributeUpdateWrite
        ? runUpdateSqliteMigration(db, pathname, write, { close })
        : write();
    },
    assertSettled() {
      assertSameFile();
      assertTransactionUsable(db);
      if (db.isOpen && db.isTransaction) {
        throw new Error("Existing-state writer retained an unsettled transaction");
      }
      if (db.isOpen) {
        assertNoActiveSqliteReaders(db, "Existing-state writer");
      }
    },
    close,
  };
}

/** Reuse the admitted physical schema without running the candidate's version migrations. */
function createExistingPostgresStateWriter(
  pathname: string,
  contract: OneShotWriteContract,
  assertSameFile: () => void,
) {
  const connection = withEngineStoreAdmission(() => openExistingStatePostgresConnection(pathname));
  if (!connection) {
    throw new Error("Existing PostgreSQL state writer requires its selected engine");
  }
  const { db } = connection.database;
  const tables = getCanonicalSqliteTableNames(contract.schemaSql);
  return {
    run<T>(operation: ExistingWriteOperation<T>, options: ExistingWriteOptions) {
      if (!db.isOpen) {
        throw new Error("Existing-state writer is closed.");
      }
      if (options.database || options.readOnly) {
        throw new Error("Existing-state writes require their own tracked writable connection.");
      }
      const env = options.env ?? process.env;
      if (resolveDatabasePath({ path: options.path, env }) !== pathname) {
        throw new Error("Existing-state writer cannot change its database path.");
      }
      let callbackEntered = false;
      return withEngineStoreAdmission(() =>
        withPostgresSchemaAdmissionRetry(
          db,
          () =>
            runManagedStateTransaction(
              db,
              () => {
                assertSameFile();
                assertNoxilStateWriteAllowed({ database: db, databasePath: pathname, env });
                const catalog = requireStatePostgresPhysicalFacts(db).catalog;
                for (const table of tables) {
                  if (contract.initializeAdditiveSchema) {
                    ensureStatePostgresFragment(db, table);
                  } else if (
                    !catalog.some((fact) => fact.kind === "table" && fact.table === table)
                  ) {
                    throw new Error(`Existing PostgreSQL state schema is missing ${table}`);
                  }
                }
                callbackEntered = true;
                const value = operation({ db, path: pathname, recoveryChanges: [] });
                assertSameFile();
                return value;
              },
              {
                databaseLabel: pathname,
                operationLabel: contract.operationLabel,
                beginLockFailureReporting: contract.beginLockFailureReporting,
              },
            ),
          () => !callbackEntered,
        ),
      );
    },
    assertSettled() {
      assertSameFile();
      assertTransactionUsable(db);
      if (!db.isOpen) {
        throw new Error("Existing-state writer retained a closed PostgreSQL connection");
      }
      if (db.isTransaction) {
        throw new Error("Existing-state writer retained an unsettled transaction");
      }
    },
    close() {
      connection.close();
    },
  };
}
