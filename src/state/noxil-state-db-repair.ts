import { existsSync } from "node:fs";
import { extractErrorCode } from "@noxil/normalization-core/error-coercion";
import {
  prepareClientCredentialMigration,
  prepareClientCredentialMigrationCustody,
  recoverClientCredentialStore,
} from "../infra/client-credential-migration.js";
import type { ClientCredentialCustody } from "../infra/client-credential-store.js";
import { clearNodeSqliteKyselyCacheForDatabase } from "../infra/kysely-sync.js";
import { openNodeSqliteDatabase } from "../infra/node-sqlite.js";
import { formatSchemaMigrationFailure } from "../infra/schema-migration-diagnostics.js";
import { setSqliteBusyTimeout } from "../infra/sqlite-busy-timeout.js";
import { revokeSqliteDatabaseAdmissions } from "../infra/sqlite-database-admission.js";
import { isSqliteLockError } from "../infra/sqlite-error-diagnostics.js";
import {
  repairDoctorSqliteIndexCorruption,
  prepareDoctorSqliteIndexCorruption,
} from "../infra/sqlite-index-recovery.js";
import { repairCanonicalSqliteIndexes } from "../infra/sqlite-index-schema.js";
import { assertSqliteIntegrity } from "../infra/sqlite-integrity.js";
import { NoxilStateOwnershipError } from "../infra/sqlite-lifecycle-errors.js";
import { configureSqliteMaintenanceCache } from "../infra/sqlite-maintenance-cache.js";
import { resolveSqliteInspectionSignal } from "../infra/sqlite-readonly-worker-context.js";
import { assertSqliteSchemaTablesPresent } from "../infra/sqlite-schema-contract.js";
import { migrateSqliteSchemaToStrictInTransaction } from "../infra/sqlite-strict.js";
import { runSqliteImmediateTransactionSync } from "../infra/sqlite-transaction.js";
import { readSqliteUserVersion } from "../infra/sqlite-user-version.js";
import { migrateLegacyCronRunLogsToTaskRuns } from "../infra/state-migrations.cron-run-logs.js";
import {
  runUpdateSqliteMigration,
  runUpdateSqliteMigrationAsync,
} from "../infra/update-doctor-migration-context.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { hasPreJournalStateSchema } from "./agent-deletion-journal-history.js";
import { clearNoxilDatabaseQuarantine } from "./noxil-quarantine-store.js";
import { publishStateRuntimeSchemaAdmission } from "./noxil-state-db-admission.js";
import { repairAuditEventsSchema } from "./noxil-state-db-audit-migration.js";
import { clearNoxilStateDatabaseOpenFailure } from "./noxil-state-db-cache.js";
import {
  LAZY_ADDITIVE_STATE_TABLES,
  DOCTOR_OWNED_STATE_TABLES,
  NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  NOXIL_STATE_SCHEMA_VERSION,
  NOXIL_STATE_STRICT_SCHEMA_VERSION,
} from "./noxil-state-db-contract.js";
import { openDoctorStateSchemaReadAdmission } from "./noxil-state-db-doctor-schema.js";
import { assertCurrentStateRuntimeSchema } from "./noxil-state-db-fast-path.js";
import { migrateHistoricalStateImports } from "./noxil-state-db-historical-imports.js";
import {
  assertMigratedStateTableIntegrity,
  assertNoxilStateDatabaseOwner,
  markCurrentStateSchemaVersion,
  migrateBoundedStateSchema,
  noxilStateMigrationAssertions,
  versionedStateMigrations,
  runStateSchemaMigrationTransaction,
  executeCanonicalStateSchema,
  prepareStateDatabaseSchemaRepair,
} from "./noxil-state-db-maintenance.js";
import * as operatorApprovalMigration from "./noxil-state-db-operator-approval-migration.js";
import { ensureNoxilStatePermissions } from "./noxil-state-db-permissions.js";
import {
  classifyStateDatabaseIntegrity,
  hasRecordedStateDatabaseDamage,
} from "./noxil-state-db-repair-pending.js";
import {
  ensureAdditiveStateColumns,
  ensureFirstUseAdditiveStateColumnsForStrictMigration,
} from "./noxil-state-db-schema-additive.js";
import { tableExists } from "./noxil-state-db-schema-helpers.js";
import { assertNoxilStateSchemaRepairAllowed } from "./noxil-state-db-schema-policy.js";
import {
  assertCanonicalAgentDatabasesPrimaryKey,
  assertCanonicalStateSchemaShape,
  dropLegacyStateTables,
  migrateAgentDatabaseRelativePaths as migrateAgentPaths,
  migrateWorkerPlacementExecutionModeSchema,
  normalizeSqliteText,
  repairLegacyGatewayRestartHandoffsForStrictMigration,
} from "./noxil-state-db-schema-repair.js";
import { ensureNoxilStateRuntimeSchema } from "./noxil-state-db-schema-runtime.js";
import { migrateSingletonStateFoldInV12 } from "./noxil-state-db-schema-v12-foldin.js";
import { migratePredicateColumnsV21 } from "./noxil-state-db-schema-v21-columns.js";
import { readStateSchemaContentVersion } from "./noxil-state-db-schema-version.js";
import * as sessionWatchMigration from "./noxil-state-db-session-watch-migration.js";
import { isUninitializedNativeStartupDatabase } from "./noxil-state-db-startup-checkpoint.js";
import * as retirements from "./noxil-state-db-table-retirements.js";
import { hasOrphanTaskDeliveryRows } from "./noxil-state-db-task-delivery-recovery-preservation.js";
import {
  recoverOrphanTaskDeliveryRows,
  prepareOrphanTaskDeliveryRecovery,
} from "./noxil-state-db-task-delivery-recovery.js";
import { describeAgentPathMigration } from "./noxil-state-db.paths.js";
import { assertNoxilStateWriteAllowed } from "./noxil-state-ownership.js";
import { getNoxilStateRuntimeSchema } from "./noxil-state-schema-compatibility.js";
import { NOXIL_STATE_SCHEMA_SQL } from "./noxil-state-schema.js";
import { UpdateSchemaRefusalError } from "./noxil-update-schema-refusal.js";
import { resolveSchemaMigrationIntegrityCheck } from "./schema-migration-backup-scope.js";

export function repairStateSchema(
  pathname: string,
  env: NodeJS.ProcessEnv,
  scope: "automatic" | "doctor" | "readability" | "indexes" | "version",
  integrityCheck: "quick" | "full" = "quick",
  legacyCronDefaultStoreKey?: string,
) {
  assertNoxilStateSchemaRepairAllowed(pathname);
  // This private handle rebuilds referenced tables and is closed after repair.
  const db = openNodeSqliteDatabase(pathname, { enableForeignKeyConstraints: false });
  try {
    return runUpdateSqliteMigration(db, pathname, () =>
      repairOpenedStateSchema(db, pathname, env, scope, integrityCheck, legacyCronDefaultStoreKey),
    );
  } finally {
    if (db.isOpen) {
      clearNodeSqliteKyselyCacheForDatabase(db);
      db.close();
    }
  }
}

type StateSchemaRepairStep = {
  sync(): void;
  prepare(): Promise<void | (() => void)>;
};

function repairOpenedStateSchema(...args: Parameters<typeof repairOpenedStateSchemaSteps>) {
  const operation = repairOpenedStateSchemaSteps(...args);
  let step = operation.next();
  while (!step.done) {
    try {
      step.value.sync();
      step = operation.next();
    } catch (error) {
      step = operation.throw(error);
    }
  }
  return step.value;
}

/** Await preservation between attributed native phases, never inside a write transaction. */
export async function repairStateSchemaAsync(
  ...args: Parameters<typeof repairStateSchema>
): Promise<ReturnType<typeof repairStateSchema>> {
  const [pathname, env, scope, integrityCheck = "quick", legacyCronDefaultStoreKey] = args;
  const signal = resolveSqliteInspectionSignal(getAsyncWorkSignal());
  signal?.throwIfAborted();
  assertNoxilStateSchemaRepairAllowed(pathname);
  const db = openNodeSqliteDatabase(pathname, { enableForeignKeyConstraints: false });
  const preparation: { credentialCustody?: ClientCredentialCustody | null } = {};
  const operation = repairOpenedStateSchemaSteps(
    db,
    pathname,
    env,
    scope,
    integrityCheck,
    legacyCronDefaultStoreKey,
    preparation,
  );
  const resume = (failure?: { error: unknown }, prepared?: void | (() => void)) =>
    runUpdateSqliteMigrationAsync(
      db,
      pathname,
      () => {
        signal?.throwIfAborted();
        return failure ? operation.throw(failure.error) : operation.next(prepared);
      },
      {
        companions: preparation.credentialCustody ? [preparation.credentialCustody] : [],
      },
    );
  try {
    // Native reads can recover a journal or rebuild retained WAL evidence before yielding.
    const capture =
      !["doctor", "version", "readability"].includes(scope) || existsSync(`${pathname}-wal`);
    let step = capture || existsSync(`${pathname}-journal`) ? await resume() : operation.next();
    while (!step.done) {
      let failure: { error: unknown } | undefined;
      let prepared: void | (() => void) = undefined;
      try {
        prepared = await step.value.prepare();
      } catch (error) {
        failure = { error };
      }
      step = await resume(failure, prepared);
    }
    signal?.throwIfAborted();
    return step.value;
  } finally {
    try {
      operation.return({ changes: [], warnings: [] });
    } finally {
      try {
        preparation.credentialCustody?.close();
      } finally {
        if (db.isOpen) {
          clearNodeSqliteKyselyCacheForDatabase(db);
          db.close();
        }
      }
    }
  }
}

function* repairOpenedStateSchemaSteps(
  db: import("node:sqlite").DatabaseSync,
  pathname: string,
  env: NodeJS.ProcessEnv,
  scope: "automatic" | "doctor" | "readability" | "indexes" | "version",
  integrityCheck: "quick" | "full",
  legacyCronDefaultStoreKey?: string,
  preparation: { credentialCustody?: ClientCredentialCustody | null } = {},
): Generator<
  StateSchemaRepairStep,
  { changes: string[]; warnings: string[]; failure?: unknown },
  void | (() => void)
> {
  const rebuiltIndexNames = new Set<string>();
  let indexChanges: string[] = [];
  let ownershipRefused = false;
  const assertWriteAllowed = () =>
    assertNoxilStateWriteAllowed({
      database: db,
      databasePath: pathname,
      env,
      inspectOwnership: scope === "automatic" ? undefined : true,
    });
  try {
    if (scope !== "automatic") {
      revokeSqliteDatabaseAdmissions(db);
    }
    setSqliteBusyTimeout(db, NOXIL_SQLITE_BUSY_TIMEOUT_MS);
    const closeReadAdmission =
      scope === "automatic" ? undefined : openDoctorStateSchemaReadAdmission(db);
    try {
      assertWriteAllowed();
      assertCanonicalAgentDatabasesPrimaryKey(db, pathname);
    } finally {
      closeReadAdmission?.();
    }
    ensureNoxilStatePermissions(pathname, env);
    if (scope === "automatic") {
      return {
        changes: ensureNoxilStateRuntimeSchema(
          db,
          pathname,
          env,
          {
            kind: "existing",
          },
          undefined,
          false,
          legacyCronDefaultStoreKey,
        ),
        warnings: [],
      };
    }
    // Normalization and private preservation readers require a readable catalog.
    // Publish its owner-rechecked repair before inspecting historical values.
    const preparedSchemaRepair =
      scope === "doctor" || scope === "readability"
        ? prepareStateDatabaseSchemaRepair(db, pathname, env)
        : undefined;
    let catalogChanges: string[] = [];
    if (preparedSchemaRepair?.needed) {
      const repairCatalog = () => {
        catalogChanges = preparedSchemaRepair.applyReadability();
      };
      const apply = yield {
        sync() {
          repairCatalog();
        },
        async prepare() {
          return repairCatalog;
        },
      };
      apply?.();
    }
    const normalizationVersion = scope === "doctor" ? readSqliteUserVersion(db) : 0;
    if (normalizationVersion > 0 && normalizationVersion < NOXIL_STATE_SCHEMA_VERSION) {
      // The first async resume can precede capture; yield before this existing repair writes.
      const applyNormalization = yield {
        sync() {
          assertWriteAllowed();
          normalizeSqliteText(db);
        },
        async prepare() {
          return () => {
            assertWriteAllowed();
            normalizeSqliteText(db);
          };
        },
      };
      applyNormalization?.();
    }
    if (scope === "version" || scope === "doctor") {
      yield {
        sync() {},
        async prepare() {
          const closeAdmission = openDoctorStateSchemaReadAdmission(db);
          let fromVersion: number;
          try {
            fromVersion = readStateSchemaContentVersion(db);
          } finally {
            closeAdmission?.();
          }
          preparation.credentialCustody =
            (await prepareClientCredentialMigrationCustody({
              path: pathname,
              env,
              fromVersion,
            })) ?? null;
        },
      };
    }
    if (scope === "version") {
      const changes = runStateSchemaMigrationTransaction(
        db,
        pathname,
        () => {
          assertNoxilStateDatabaseOwner(db, { pathname });
          const previousVersion = readStateSchemaContentVersion(db);
          if (previousVersion === 0 && !isUninitializedNativeStartupDatabase(db)) {
            throw new Error(
              "Unrecognized native bootstrap database; preserve it for explicit recovery.",
            );
          }
          prepareClientCredentialMigration(db, {
            path: pathname,
            env,
            fromVersion: previousVersion,
            custody: preparation.credentialCustody,
          });
          if (previousVersion === NOXIL_STATE_SCHEMA_VERSION) {
            recoverClientCredentialStore(db, {
              path: pathname,
              env,
              custody: preparation.credentialCustody,
            });
            return [];
          }
          const applied = migrateBoundedStateSchema(db, previousVersion, {
            env,
            legacyCronDefaultStoreKey,
            versionMigrationOnly: true,
          });
          if (!applied) {
            throw new Error(`No bounded shared-state migration from v${previousVersion}.`);
          }
          markCurrentStateSchemaVersion(db);
          assertMigratedStateTableIntegrity(db, pathname, previousVersion);
          return applied;
        },
        {
          busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS,
          databaseLabel: pathname,
          operationLabel: "state.schema.version-migration",
        },
      );
      // Full-shape admission and quarantine cleanup belong to later Doctor repair.
      return { changes, warnings: [] };
    }
    const repairAdmittedSchema =
      preparedSchemaRepair ?? prepareStateDatabaseSchemaRepair(db, pathname, env);
    const canInspectIndexes =
      scope !== "readability" && (!repairAdmittedSchema.needed || catalogChanges.length > 0);
    let previousVersion = canInspectIndexes ? readStateSchemaContentVersion(db) : undefined;
    let integrity =
      previousVersion === undefined
        ? undefined
        : resolveSchemaMigrationIntegrityCheck(
            {
              kind: "state",
              foundVersion: previousVersion,
              supportedVersion: NOXIL_STATE_SCHEMA_VERSION,
            },
            integrityCheck,
          );
    const assertIndexRepairCurrent = () => {
      assertNoxilStateDatabaseOwner(db, { pathname });
      assertWriteAllowed();
    };
    const recordedDamage = canInspectIndexes && hasRecordedStateDatabaseDamage(pathname, env);
    let scanCorruptIndexes = recordedDamage || (scope === "indexes" && integrityCheck === "full");
    let sourceIntegrityVerified = false;
    if (canInspectIndexes && !scanCorruptIndexes) {
      // Known orphan rows ("foreign-key") retain their preserving recovery inside the write transaction.
      const verdict = classifyStateDatabaseIntegrity(db, pathname, integrity ?? {});
      sourceIntegrityVerified = verdict === "verified";
      scanCorruptIndexes = verdict === "corrupt";
    }
    if (canInspectIndexes && scanCorruptIndexes) {
      let applyIndexRepair: (() => string[]) | undefined;
      const repairOptions = { label: "shared-state", assertCurrent: assertIndexRepairCurrent };
      yield {
        sync() {
          indexChanges = repairDoctorSqliteIndexCorruption(db, pathname, repairOptions);
        },
        async prepare() {
          applyIndexRepair = await prepareDoctorSqliteIndexCorruption(db, pathname, repairOptions);
        },
      };
      if (applyIndexRepair) {
        indexChanges = applyIndexRepair();
      }
    }
    if (indexChanges.length > 0) {
      sourceIntegrityVerified = true;
    } else if (recordedDamage) {
      // A clean quick result cannot retire a recorded full-integrity failure.
      assertSqliteIntegrity(db, pathname);
      sourceIntegrityVerified = true;
    }
    if (scope === "indexes") {
      if (canInspectIndexes && (indexChanges.length > 0 || recordedDamage)) {
        runSqliteImmediateTransactionSync(
          db,
          () => {
            assertIndexRepairCurrent();
            if (!clearNoxilDatabaseQuarantine(pathname, { env })) {
              throw new Error(
                `Repaired ${pathname}, but its quarantine record could not be cleared.`,
              );
            }
            clearNoxilStateDatabaseOpenFailure(pathname);
          },
          {
            databaseLabel: pathname,
            operationLabel: "state.schema.quarantine-clear",
          },
        );
      }
      return { changes: indexChanges, warnings: [] };
    }
    if (scope === "readability") {
      if (hasOrphanTaskDeliveryRows(db)) {
        let recover = () => recoverOrphanTaskDeliveryRows(db, pathname);
        yield {
          sync() {},
          async prepare() {
            recover = await prepareOrphanTaskDeliveryRecovery(db, pathname);
          },
        };
        catalogChanges.push(
          ...runSqliteImmediateTransactionSync(
            db,
            () => {
              assertWriteAllowed();
              return recover();
            },
            {
              busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS,
              databaseLabel: pathname,
              operationLabel: "state.schema.readability-recovery",
            },
          ),
        );
      }
      return { changes: catalogChanges, warnings: [] };
    }
    const applied: string[] = [...catalogChanges, ...indexChanges];
    let recover = () => recoverOrphanTaskDeliveryRows(db, pathname);
    if (
      (!preparedSchemaRepair?.needed || catalogChanges.length > 0) &&
      hasOrphanTaskDeliveryRows(db)
    ) {
      yield {
        sync() {},
        async prepare() {
          recover = await prepareOrphanTaskDeliveryRecovery(db, pathname);
        },
      };
    }
    const changes = runStateSchemaMigrationTransaction(
      db,
      pathname,
      () => {
        previousVersion ??= readStateSchemaContentVersion(db);
        integrity ??= resolveSchemaMigrationIntegrityCheck(
          {
            kind: "state",
            foundVersion: previousVersion,
            supportedVersion: NOXIL_STATE_SCHEMA_VERSION,
          },
          integrityCheck,
        );
        if (previousVersion === 0 && !isUninitializedNativeStartupDatabase(db)) {
          throw new Error(
            "Unrecognized native bootstrap database; preserve it for explicit recovery.",
          );
        }
        const preAuditSchema = previousVersion === 1 && !tableExists(db, "audit_events");
        if (preAuditSchema) {
          assertNoxilStateDatabaseOwner(db, { pathname });
        }
        prepareClientCredentialMigration(db, {
          path: pathname,
          env,
          fromVersion: previousVersion,
          custody: preparation.credentialCustody,
        });
        applied.push(...recover());
        if (!sourceIntegrityVerified) {
          assertSqliteIntegrity(db, pathname, integrity);
        }
        applied.push(...migrateHistoricalStateImports(db, previousVersion, "doctor"));
        if (previousVersion !== NOXIL_STATE_SCHEMA_VERSION) {
          noxilStateMigrationAssertions.get(previousVersion)?.(db, { pathname });
          const boundedChanges = migrateBoundedStateSchema(db, previousVersion, {
            env,
            legacyCronDefaultStoreKey,
          });
          if (boundedChanges) {
            applied.push(...boundedChanges);
            markCurrentStateSchemaVersion(db);
            assertCurrentStateRuntimeSchema(db, pathname);
            assertMigratedStateTableIntegrity(db, pathname, previousVersion);
            return applied;
          }
        }
        const includeAgentDeletionJournal =
          tableExists(db, "agent_deletion_journal") || hasPreJournalStateSchema(db);
        if (previousVersion === NOXIL_STATE_SCHEMA_VERSION) {
          recoverClientCredentialStore(db, {
            path: pathname,
            env,
            custody: preparation.credentialCustody,
          });
          // Current-schema doctor repair may normalize recognized columns or
          // table options, but it must never recreate a missing table empty.
          assertSqliteSchemaTablesPresent(db, pathname, NOXIL_STATE_SCHEMA_SQL, {
            allowedMissingTables: [...LAZY_ADDITIVE_STATE_TABLES, ...DOCTOR_OWNED_STATE_TABLES],
          });
        }
        dropLegacyStateTables(db);
        applied.push(...retirements.runRetiredStateTableMigrations(db, previousVersion));
        if (migrateSingletonStateFoldInV12(db, previousVersion)) {
          applied.push("Folded singleton state tables into config_machine_state (v12)");
        }
        if (migrateWorkerPlacementExecutionModeSchema(db, previousVersion)) {
          applied.push("Migrated cloud worker placements to execution modes");
        }
        applied.push(
          ...describeAgentPathMigration(migrateAgentPaths(db, previousVersion, pathname)),
        );
        if (repairAuditEventsSchema(db)) {
          applied.push(
            `Migrated shared state audit event ledger → versioned message lifecycle schema`,
          );
        }
        applied.push(...operatorApprovalMigration.repairOperatorApprovalSchema(db));
        const needsSessionWatchMigration =
          sessionWatchMigration.needsSessionWatchCursorProvenanceMigration(db, previousVersion);
        const sessionWatchResult = sessionWatchMigration.migrateSessionWatchCursorProvenance(db);
        if (needsSessionWatchMigration) {
          applied.push(
            `Migrated shared state session watch cursors → provenance column (${sessionWatchResult.migratedAmbientWatches} ambient, ${sessionWatchResult.removedLegacySentinels} sentinels removed)`,
          );
        }
        assertCanonicalStateSchemaShape(db, pathname);
        // Recognized native bootstrap and schema-1 stores predate audit; Doctor must
        // finish their schema before later workspace and agent readers consume it.
        if (previousVersion === 0 || preAuditSchema || tableExists(db, "audit_events")) {
          // Historical delivery repair below already writes and reads the promoted columns.
          if (migratePredicateColumnsV21(db, previousVersion)) {
            applied.push(
              "Derived meeting transcript selectors and bounded delivery retention columns (v21)",
            );
          }
          ensureAdditiveStateColumns(db, "repair");
          for (const migration of versionedStateMigrations) {
            if (migration.migrate(db, previousVersion, { env, legacyCronDefaultStoreKey })) {
              applied.push(migration.applied);
            }
          }
          executeCanonicalStateSchema(db, {
            includeVersionLazyAdditiveTables: previousVersion !== NOXIL_STATE_SCHEMA_VERSION,
            includeAgentDeletionJournal,
          });
          migrateLegacyCronRunLogsToTaskRuns(db);
          if (previousVersion < NOXIL_STATE_STRICT_SCHEMA_VERSION) {
            repairLegacyGatewayRestartHandoffsForStrictMigration(db);
            ensureFirstUseAdditiveStateColumnsForStrictMigration(db);
          }
          const strictMigration = migrateSqliteSchemaToStrictInTransaction(
            db,
            getNoxilStateRuntimeSchema({
              includeVersionLazyAdditiveTables: previousVersion !== NOXIL_STATE_SCHEMA_VERSION,
              includeAgentDeletionJournal: tableExists(db, "agent_deletion_journal"),
            }),
            { databaseLabel: pathname, integrityCheck },
          );
          if (strictMigration.migratedTables.length > 0) {
            applied.push(
              `Migrated shared state tables to SQLite STRICT typing (${strictMigration.migratedTables.length})`,
            );
          }
          for (const name of repairCanonicalSqliteIndexes(db, pathname, NOXIL_STATE_SCHEMA_SQL, {
            verifyPhysicalIntegrity: false,
            integrity,
          })) {
            rebuiltIndexNames.add(name);
          }
        }
        markCurrentStateSchemaVersion(db, {
          createMetadataIfMissing: previousVersion < NOXIL_STATE_SCHEMA_VERSION,
        });
        if (readStateSchemaContentVersion(db) === NOXIL_STATE_SCHEMA_VERSION) {
          assertCurrentStateRuntimeSchema(db, pathname);
        }
        if (previousVersion < NOXIL_STATE_SCHEMA_VERSION) {
          assertMigratedStateTableIntegrity(db, pathname, previousVersion, true);
        }
        if (rebuiltIndexNames.size > 0) {
          applied.push(`Rebuilt canonical shared-state SQLite indexes (${rebuiltIndexNames.size})`);
        }
        return applied;
      },
      {
        busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS,
        databaseLabel: pathname,
        operationLabel: "state.schema.repair",
      },
      () => {
        applied.push(...repairAdmittedSchema.apply());
        configureSqliteMaintenanceCache(db);
      },
    );
    const quarantineCleared = clearNoxilDatabaseQuarantine(pathname, { env });
    clearNoxilStateDatabaseOpenFailure(pathname);
    if (readStateSchemaContentVersion(db) === NOXIL_STATE_SCHEMA_VERSION) {
      publishStateRuntimeSchemaAdmission(db, true);
    }
    return {
      changes,
      warnings: quarantineCleared
        ? []
        : [
            `Persisted quarantine record for ${pathname} could not be cleared; rerun noxil doctor --fix so the repaired database is not refused again.`,
          ],
    };
  } catch (err) {
    if (err instanceof UpdateSchemaRefusalError) {
      throw err;
    }
    if (err instanceof NoxilStateOwnershipError) {
      ownershipRefused = true;
      throw err;
    }
    // Reaching this catch inside doctor means repair itself refused or failed,
    // so the runtime asserts' "run noxil doctor --fix" advice is circular here.
    const warning = formatSchemaMigrationFailure(
      "Failed migrating shared state database schema",
      pathname,
      err,
    );
    const reason =
      scope === "automatic"
        ? warning
        : warning.replace(
            /has a legacy ([a-z ]+) schema; run noxil doctor --fix to migrate it\.?/u,
            "has a legacy $1 schema; automatic repair refused the unrecognized schema shape.",
          );
    // Keep the existing fixed public classification separate from local cause details.
    const diagnostic =
      extractErrorCode(err) === "CLIENT_CREDENTIAL_SOCKET_INVALID"
        ? "Client credential socket material is invalid.\n"
        : "";
    return {
      changes: indexChanges,
      warnings: [`${diagnostic}${reason}`],
      // Warnings stay text; a caller refusing on them can still tell blocked from failed.
      ...(isSqliteLockError(err) ? { failure: err } : {}),
    };
  } finally {
    if (!ownershipRefused) {
      ensureNoxilStatePermissions(pathname, env);
    }
  }
}
