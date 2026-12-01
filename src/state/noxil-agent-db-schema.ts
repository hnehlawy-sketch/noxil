import type { DatabaseSync } from "node:sqlite";
import { migrateMemoryIndexSourcesIdentity } from "../../packages/memory-host-sdk/src/host/memory-schema.js";
import { setSqliteBusyTimeout } from "../infra/sqlite-busy-timeout.js";
import { revokeSqliteDatabaseAdmissions } from "../infra/sqlite-database-admission.js";
import { repairCanonicalSqliteIndexes } from "../infra/sqlite-index-schema.js";
import {
  assertSqliteIntegrity,
  runSqliteIntegrityOperationSync,
  type SqliteIntegrityOperation,
} from "../infra/sqlite-integrity.js";
import {
  admitSqliteSchema,
  getAdmittedSqliteSchemaFacts,
  invalidateSqliteSchemaFacts,
  isSqliteSchemaAdmissionCold,
} from "../infra/sqlite-schema-facts.js";
import { migrateSqliteSchemaToStrictInTransaction } from "../infra/sqlite-strict.js";
import { runSqliteImmediateTransactionSync } from "../infra/sqlite-transaction.js";
import { readSqliteUserVersion } from "../infra/sqlite-user-version.js";
import { configureSqlitePreSchemaPragmas } from "../infra/sqlite-wal.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { normalizeAgentId } from "../routing/session-key.js";
import { assertAgentDeletionRecoveryAllowsMutation } from "./agent-deletion-journal-recovery.js";
import * as agentDeletion from "./agent-deletion-journal.js";
import {
  AGENT_ACTIVE_EVENT_FACTS_SCHEMA_VERSION,
  AGENT_ACTIVE_EVENT_FACTS_SQL,
} from "./noxil-agent-active-event-facts-schema.js";
import { ensureNoxilAgentBoardSchemaInTransaction } from "./noxil-agent-board-schema.js";
import {
  ensureLegacySessionEntryValidityTriggers,
  migrateCanonicalSessionWriterValidation,
  seedCanonicalSessionValidationPending,
} from "./noxil-agent-canonical-validation-migration.js";
import {
  adoptCanonicalSessionValidationSchema,
  canonicalSessionValidationSchemaSql,
} from "./noxil-agent-canonical-validation-schema.js";
import { AGENT_COLD_ARCHIVE_CHUNKS_SQL } from "./noxil-agent-cold-archive-chunks-schema.js";
import { migrateAgentColdNavigationInTransaction } from "./noxil-agent-cold-navigation-schema.js";
import {
  AGENT_CREATION_OPERATIONS_SCHEMA_VERSION,
  AGENT_CREATION_OPERATIONS_SQL,
} from "./noxil-agent-creation-operations-schema.js";
import {
  AGENT_COLD_ARCHIVE_CHUNKS_SCHEMA_VERSION,
  AGENT_COLD_NAVIGATION_SCHEMA_VERSION,
  AGENT_INDEX_RETIREMENT_SCHEMA_VERSION,
  AGENT_MEDIA_SCHEMA_VERSION,
  AGENT_MEMORY_REVISION_SCHEMA_VERSION,
  AGENT_STORAGE_SCHEMA_VERSION,
  AGENT_JSON_PREDICATE_SCHEMA_VERSION,
  AGENT_OUTBOX_SEQUENCE_SCHEMA_VERSION,
  AGENT_WRITE_LAYOUT_SCHEMA_VERSION,
  AGENT_TRAJECTORY_STORAGE_SCHEMA_VERSION,
  CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION,
  CANONICAL_SESSION_WRITER_VALIDATION_SCHEMA_VERSION,
  NOXIL_AGENT_SCHEMA_VERSION,
  type NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import * as maintenanceAuthority from "./noxil-agent-db-lease.js";
import { migrateNoxilAgentSchema } from "./noxil-agent-db-legacy-schema.js";
import * as maintenanceLease from "./noxil-agent-db-maintenance-authority.js";
import { persistAgentSchemaMetadata } from "./noxil-agent-db-metadata-write.js";
import { ensureNoxilAgentDatabasePermissions } from "./noxil-agent-db-permissions.js";
import { registerNoxilAgentDatabase } from "./noxil-agent-db-registry.js";
import {
  admitNoxilAgentDatabaseSchema,
  agentDatabaseIntegrityBeforeMutationSteps,
} from "./noxil-agent-db-schema-admission.js";
import {
  getNoxilAgentMigrationSchema,
  assertExistingAgentSchemaOwner,
  assertNoxilAgentCurrentRuntimeSchema,
  assertNoxilAgentSchemaContains,
  assertSupportedAgentSchemaVersion,
  assertAgentSchemaVersion,
  finishAgentSchemaMigration,
  hasPendingMemoryChunkMetadataMigration,
  migrateMemoryChunkMetadataSchema,
  migrateRetiredAgentStateLeaseSchema,
  ensureSessionKeyContractSchemaInTransaction,
  ensureSessionReactionsSchemaInTransaction,
  readExistingAgentSchemaMeta,
  repairAndAssertNoxilAgentV14SchemaForMigration,
  repairAndAssertNoxilAgentV16Validity,
} from "./noxil-agent-db-schema-helpers.js";
import { hasAgentDatabaseApplicationSchema } from "./noxil-agent-db-schema-read.js";
import {
  backfillSessionConversations,
  assertSupportedAgentMigrationSchemas,
  ensureSessionAdditiveColumns,
  ensureSessionEntryValidityProjection,
  migrateConversationDeliveryTargetColumn,
  migrateSessionAccessVersionSteps,
  migrateSessionCreatorNamespaces,
  migrateSessionTranscriptActiveProjection,
  migrateSessionTranscriptGenerations,
} from "./noxil-agent-db-session-migrations.js";
import { migrateSessionNodesAndWindows } from "./noxil-agent-db-session-nodes-migration.js";
import {
  isPersistentNoxilAgentDatabasePath,
  resolveNoxilAgentSqlitePath,
} from "./noxil-agent-db.paths.js";
import { AGENT_INDEX_RETIREMENT_SQL } from "./noxil-agent-index-retirement-migration.js";
import { migrateAgentJsonPredicatesInTransaction } from "./noxil-agent-json-predicate-schema.js";
import { AGENT_MEMORY_REVISION_SQL } from "./noxil-agent-memory-revision-migration.js";
import { migrateOutboxEnqueueSequenceInTransaction } from "./noxil-agent-outbox-sequence-migration.js";
import { migrateSessionParticipantsSchema } from "./noxil-agent-participants-migration.js";
import {
  AGENT_PENDING_INPUT_ENDINGS_SCHEMA_VERSION,
  migrateAgentPendingInputEndingsInTransaction,
} from "./noxil-agent-pending-input-endings-schema.js";
import { interruptHistoricalPendingInputs } from "./noxil-agent-pending-inputs-schema.js";
import { migrateSessionEntrySnapshotsInTransaction } from "./noxil-agent-session-snapshots-migration.js";
import {
  SESSION_ENTRY_SNAPSHOTS_SCHEMA_VERSION,
  withoutSessionEntrySnapshotsSchema,
} from "./noxil-agent-session-snapshots-schema.js";
import { migrateAgentStorageInTransaction } from "./noxil-agent-storage-migration.js";
import { withLegacyAgentStorageSchema } from "./noxil-agent-storage-schema.js";
import {
  AGENT_TOOL_USAGE_SCHEMA_VERSION,
  AGENT_TOOL_USAGE_SQL,
} from "./noxil-agent-tool-usage-schema.js";
import {
  migrateAgentTrajectoryStorageInTransaction,
  withoutTrajectoryPayloadColumns,
} from "./noxil-agent-trajectory-storage-migration.js";
import { migrateAgentWriteLayoutInTransaction } from "./noxil-agent-write-layout-migration.js";
import { getNoxilDatabaseMaintenanceScope } from "./noxil-state-db-async-lifecycle.js";
import { tableExists } from "./noxil-state-db-schema-helpers.js";
import { normalizeSqliteText } from "./noxil-state-db-schema-repair.js";
import {
  NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  runNoxilStateWriteTransaction,
} from "./noxil-state-db.js";
import { resolveSchemaMigrationIntegrityCheck } from "./schema-migration-backup-scope.js";
import { resolveSchemaMigrationIntegrityTables } from "./schema-migration-integrity-tables.js";

const agentDbLog = createSubsystemLogger("state/agent-db");

type AgentSchemaMutationGuard = <T>(run: () => T) => T;

function ensureAgentSchema(
  db: DatabaseSync,
  agentId: string,
  pathname: string,
  targetVersion = NOXIL_AGENT_SCHEMA_VERSION,
  withCommit: AgentSchemaMutationGuard = (run) => run(),
  onMigrationWarning?: (warning: string) => void,
  versionMigrationOnly = false,
  integrityCheck?: "quick" | "full",
): void {
  const warnings: string[] = [];
  const schemaSql = getNoxilAgentMigrationSchema(targetVersion);
  // FK enforcement must be off before BEGIN: PRAGMA foreign_keys is a silent
  // no-op inside a transaction, and legacy owner-table rebuilds would otherwise
  // cascade-delete their children. Steady-state enforcement is restored below.
  db.exec("PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = OFF;");
  let created = false;
  try {
    const mutate = () => {
      // A competing initializer may claim an unowned file while BEGIN waits.
      // Read its authoritative owner and schema only after acquiring the writer lock.
      invalidateSqliteSchemaFacts(db);
      const metadata = readExistingAgentSchemaMeta(db);
      assertExistingAgentSchemaOwner(metadata, agentId, pathname);
      const previousVersion = assertSupportedAgentSchemaVersion(db, pathname);
      const integrity = resolveSchemaMigrationIntegrityCheck(
        { kind: "agent", foundVersion: previousVersion, supportedVersion: targetVersion },
        integrityCheck,
      );
      const isEmptyDatabase = previousVersion === 0 && !hasAgentDatabaseApplicationSchema(db);
      const schemaMigration =
        previousVersion < targetVersion && (previousVersion > 0 || metadata !== null);
      const identityMigration = targetVersion >= 18 && schemaMigration;
      if (identityMigration && metadata?.schemaVersion !== previousVersion) {
        throw new Error(
          `Agent schema markers disagree for ${pathname}; stop the Gateway and preserve the state directory. Restore a verified backup into a fresh directory with noxil backup restore <archive.tar.gz> --target <fresh-directory>, or see https://docs.noxil.invalid/cli/update/repair-and-recovery#agent-schema-markers-disagree.`,
        );
      }
      if (previousVersion > targetVersion) {
        if (targetVersion === NOXIL_AGENT_SCHEMA_VERSION) {
          // A compatible newer writer owns its version and floor; runtime open must not rewrite either.
          assertNoxilAgentCurrentRuntimeSchema(db, { agentId, pathname });
          return;
        }
        throw new Error(
          `Noxil agent database ${pathname} uses schema version ${previousVersion}; expected at most ${targetVersion} for this migration.`,
        );
      }
      if (!isEmptyDatabase && previousVersion < targetVersion) {
        assertSupportedAgentMigrationSchemas(db, pathname, previousVersion);
      }
      const assertMigration = () => {
        if (!schemaMigration) {
          return;
        }
        if (identityMigration) {
          maintenanceLease.assertAgentDatabaseMaintenanceAuthority();
        }
        getNoxilDatabaseMaintenanceScope()?.assertAgentSchemaMigration({
          agentId,
          path: pathname,
          foundVersion: previousVersion,
          supportedVersion: targetVersion,
        });
      };
      assertMigration();
      if (previousVersion < targetVersion) {
        interruptHistoricalPendingInputs(db, previousVersion);
      }
      if (isEmptyDatabase && targetVersion === NOXIL_AGENT_SCHEMA_VERSION) {
        // Canonical creation has no legacy rows or definitions to converge or repair.
        db.exec(schemaSql);
        db.exec(`PRAGMA user_version = ${targetVersion};`);
        persistAgentSchemaMetadata(db, agentId, targetVersion);
        created = true;
        return;
      }
      const crossesVersion = (version: number) =>
        !isEmptyDatabase && previousVersion < version && targetVersion >= version;
      const requiresCanonicalWriterMigration = crossesVersion(
        CANONICAL_SESSION_WRITER_VALIDATION_SCHEMA_VERSION,
      );
      const requiresStorageMigration = crossesVersion(AGENT_STORAGE_SCHEMA_VERSION);
      const requiresSnapshotMigration = crossesVersion(SESSION_ENTRY_SNAPSHOTS_SCHEMA_VERSION);
      const requiresTrajectoryMigration = crossesVersion(AGENT_TRAJECTORY_STORAGE_SCHEMA_VERSION);
      const trajectorySchemaSql = requiresTrajectoryMigration
        ? withoutTrajectoryPayloadColumns(schemaSql)
        : schemaSql;
      const storageSchemaSql = requiresSnapshotMigration
        ? withoutSessionEntrySnapshotsSchema(trajectorySchemaSql)
        : trajectorySchemaSql;
      const migrationSchemaSql = requiresStorageMigration
        ? withLegacyAgentStorageSchema(storageSchemaSql, previousVersion)
        : storageSchemaSql;
      const finishStorageMigration = () => {
        if (requiresStorageMigration) {
          migrateAgentStorageInTransaction(db, storageSchemaSql, previousVersion, warnings);
        }
        if (requiresSnapshotMigration) {
          migrateSessionEntrySnapshotsInTransaction(db);
        }
        if (requiresCanonicalWriterMigration) {
          migrateCanonicalSessionWriterValidation(db);
        }
        if (crossesVersion(AGENT_JSON_PREDICATE_SCHEMA_VERSION)) {
          migrateAgentJsonPredicatesInTransaction(db);
        }
        if (
          previousVersion < AGENT_OUTBOX_SEQUENCE_SCHEMA_VERSION &&
          targetVersion >= AGENT_OUTBOX_SEQUENCE_SCHEMA_VERSION
        ) {
          const elapsedMs = migrateOutboxEnqueueSequenceInTransaction(db);
          if (elapsedMs !== null) {
            agentDbLog.info("agent outbox enqueue sequence rebuilt", {
              agentId,
              pathname,
              elapsedMs,
            });
          }
        }
        if (crossesVersion(AGENT_WRITE_LAYOUT_SCHEMA_VERSION)) {
          migrateAgentWriteLayoutInTransaction(db);
        }
        if (crossesVersion(AGENT_INDEX_RETIREMENT_SCHEMA_VERSION)) {
          db.exec(AGENT_INDEX_RETIREMENT_SQL);
        }
        if (requiresTrajectoryMigration) {
          migrateAgentTrajectoryStorageInTransaction(db);
        }
        if (crossesVersion(AGENT_MEMORY_REVISION_SCHEMA_VERSION)) {
          db.exec(AGENT_MEMORY_REVISION_SQL);
        }
        if (crossesVersion(AGENT_COLD_ARCHIVE_CHUNKS_SCHEMA_VERSION)) {
          db.exec(AGENT_COLD_ARCHIVE_CHUNKS_SQL);
        }
        if (crossesVersion(AGENT_COLD_NAVIGATION_SCHEMA_VERSION)) {
          migrateAgentColdNavigationInTransaction(db);
        }
        if (crossesVersion(AGENT_CREATION_OPERATIONS_SCHEMA_VERSION)) {
          db.exec(AGENT_CREATION_OPERATIONS_SQL);
        }
        if (crossesVersion(AGENT_ACTIVE_EVENT_FACTS_SCHEMA_VERSION)) {
          db.exec(AGENT_ACTIVE_EVENT_FACTS_SQL);
        }
        if (crossesVersion(AGENT_TOOL_USAGE_SCHEMA_VERSION)) {
          db.exec(AGENT_TOOL_USAGE_SQL);
        }
        if (crossesVersion(AGENT_PENDING_INPUT_ENDINGS_SCHEMA_VERSION)) {
          migrateAgentPendingInputEndingsInTransaction(db);
        }
        migrateSessionAccessVersionSteps(db, crossesVersion);
        // Historical rebuilds also converge indexes. Later version steps own
        // only their declared tables; additive index repair stays at admission.
        if (previousVersion < CANONICAL_SESSION_WRITER_VALIDATION_SCHEMA_VERSION) {
          repairCanonicalSqliteIndexes(db, pathname, schemaSql, {
            verifyPhysicalIntegrity: false,
            integrity,
          });
        }
        finishAgentSchemaMigration(
          db,
          agentId,
          pathname,
          targetVersion,
          schemaSql,
          identityMigration,
          assertMigration,
          schemaMigration
            ? {
                tables: resolveSchemaMigrationIntegrityTables({
                  kind: "agent",
                  foundVersion: previousVersion,
                  supportedVersion: targetVersion,
                }),
                // A schema-only step owns only its declared relations; the next start checks the rest.
                ...(integrity.schemaOnly
                  ? {
                      foreignKeyTables: (integrity.tables ?? []).filter((table) =>
                        tableExists(db, table),
                      ),
                    }
                  : {}),
              }
            : undefined,
        );
      };
      if (
        previousVersion >= CANONICAL_SESSION_WRITER_VALIDATION_SCHEMA_VERSION &&
        previousVersion < targetVersion
      ) {
        assertAgentSchemaVersion(
          db,
          { agentId, pathname, version: previousVersion },
          getNoxilAgentMigrationSchema(previousVersion),
        );
        // Schema-25 writers predate later startup columns; read-only session
        // readers refuse a migrated database that still lacks them.
        if (!versionMigrationOnly) {
          ensureSessionAdditiveColumns(db);
        }
        finishStorageMigration();
        return;
      }
      if (
        previousVersion < targetVersion &&
        previousVersion >= CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION - 1 &&
        previousVersion < CANONICAL_SESSION_WRITER_VALIDATION_SCHEMA_VERSION &&
        targetVersion >= CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION
      ) {
        if (previousVersion >= CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION) {
          // Keep schema-21's admitted additive repairs before its exact-shape
          // preflight; the storage cutover must not retire those upgrade paths.
          migrateRetiredAgentStateLeaseSchema(db, pathname, targetVersion);
          ensureSessionAdditiveColumns(db);
          ensureSessionEntryValidityProjection(db);
          ensureLegacySessionEntryValidityTriggers(db);
          ensureSessionKeyContractSchemaInTransaction(db);
          if (hasPendingMemoryChunkMetadataMigration(db)) {
            migrateMemoryChunkMetadataSchema(db);
          }
        }
        const previousSchema = getNoxilAgentMigrationSchema(previousVersion);
        repairCanonicalSqliteIndexes(db, pathname, previousSchema, {
          verifyPhysicalIntegrity: false,
          integrity,
        });
        assertAgentSchemaVersion(
          db,
          { agentId, pathname, version: previousVersion },
          previousSchema,
        );
        if (previousVersion < CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION) {
          db.exec(canonicalSessionValidationSchemaSql(migrationSchemaSql));
          if (!requiresCanonicalWriterMigration) {
            seedCanonicalSessionValidationPending(db);
          }
        }
        finishStorageMigration();
        return;
      }
      if (previousVersion === AGENT_MEDIA_SCHEMA_VERSION) {
        ensureSessionAdditiveColumns(db);
        ensureLegacySessionEntryValidityTriggers(db);
        assertSqliteIntegrity(db, pathname, integrity);
        migrateMemoryChunkMetadataSchema(db);
        // Validate before CREATE IF NOT EXISTS can conceal missing required storage.
        // The finalizer repairs canonical indexes after the remaining migrations.
        assertNoxilAgentSchemaContains(
          db,
          pathname,
          getNoxilAgentMigrationSchema(previousVersion),
          "legacy",
          true,
        );
      }
      migrateRetiredAgentStateLeaseSchema(db, pathname, targetVersion);
      if (previousVersion === targetVersion) {
        ensureSessionAdditiveColumns(db);
        ensureSessionEntryValidityProjection(db);
        ensureSessionKeyContractSchemaInTransaction(db);
        ensureSessionReactionsSchemaInTransaction(db);
        if (hasPendingMemoryChunkMetadataMigration(db)) {
          migrateMemoryChunkMetadataSchema(db);
          db.exec(schemaSql);
        }
        // Repair canonical indexes after the same-version additive schema changes.
        repairCanonicalSqliteIndexes(db, pathname, schemaSql, {
          verifyPhysicalIntegrity: false,
          integrity: integrityCheck ? integrity : undefined,
        });
        if (previousVersion === 16) {
          repairAndAssertNoxilAgentV16Validity(db, pathname, schemaSql);
        }
        persistAgentSchemaMetadata(
          db,
          agentId,
          targetVersion,
          metadata?.minReader ?? previousVersion,
        );
        assertAgentSchemaVersion(db, { agentId, pathname, version: targetVersion }, schemaSql);
        maintenanceAuthority.assertAgentDatabaseMaintenanceAuthorityIfPresent();
        return;
      } else if (previousVersion === 14) {
        repairAndAssertNoxilAgentV14SchemaForMigration(db, { agentId, pathname });
      }
      maintenanceAuthority.renewAgentDatabaseMaintenanceAuthorityIfPresent();
      migrateMemoryIndexSourcesIdentity(db);
      migrateNoxilAgentSchema(db);
      migrateConversationDeliveryTargetColumn(db);
      if (previousVersion < 11) {
        backfillSessionConversations(db);
      }
      migrateSessionNodesAndWindows(db, previousVersion);
      maintenanceAuthority.renewAgentDatabaseMaintenanceAuthorityIfPresent();
      ensureSessionAdditiveColumns(db);
      if (targetVersion >= 18 && previousVersion < 18) {
        migrateSessionParticipantsSchema(db, pathname);
      }
      if (targetVersion >= 19) {
        migrateSessionCreatorNamespaces(db, previousVersion);
      }
      // Creator migration rewrites entry_json and invalidates its stored validity.
      ensureSessionEntryValidityProjection(db);
      maintenanceAuthority.renewAgentDatabaseMaintenanceAuthorityIfPresent();
      db.exec(migrationSchemaSql);
      if (previousVersion !== AGENT_MEDIA_SCHEMA_VERSION) {
        migrateMemoryChunkMetadataSchema(db);
      }
      if (previousVersion < targetVersion) {
        ensureNoxilAgentBoardSchemaInTransaction(db);
      }
      migrateSessionTranscriptGenerations(db, previousVersion);
      migrateSessionTranscriptActiveProjection(db, previousVersion);
      if (previousVersion < 11) {
        migrateSqliteSchemaToStrictInTransaction(db, migrationSchemaSql, {
          databaseLabel: pathname,
          integrityCheck,
        });
      }
      if (
        previousVersion < CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION &&
        targetVersion >= CANONICAL_SESSION_VALIDATION_SCHEMA_VERSION &&
        !requiresCanonicalWriterMigration
      ) {
        seedCanonicalSessionValidationPending(db);
      }
      finishStorageMigration();
    };
    runSqliteImmediateTransactionSync(db, mutate, {
      databaseLabel: pathname,
      operationLabel: "agent.schema.ensure",
      withCommit,
    });
  } finally {
    if (db.isOpen) {
      db.exec("PRAGMA foreign_keys = ON;");
    }
  }
  if (created && (isSqliteSchemaAdmissionCold(db) || getAdmittedSqliteSchemaFacts(db))) {
    // Tracked handles retain creator facts; DDL and transaction rollback invalidate them.
    admitSqliteSchema(db);
    adoptCanonicalSessionValidationSchema(db);
  }
  for (const warning of warnings) {
    const message = `Agent ${agentId}: ${warning}`;
    agentDbLog.warn(message);
    onMigrationWarning?.(message);
  }
}

/** Initialize agent schema/ownership metadata on an independently managed connection. */
export function ensureNoxilAgentDatabaseSchema(
  db: DatabaseSync,
  options: NoxilAgentDatabaseOptions & {
    register?: boolean;
    integrityCheck?: "quick" | "full";
  },
): void {
  runSqliteIntegrityOperationSync(ensureNoxilAgentDatabaseSchemaSteps(db, options));
}

/** Share one schema sequence between synchronous callers and leased maintenance. */
export function* ensureNoxilAgentDatabaseSchemaSteps(
  db: DatabaseSync,
  options: NoxilAgentDatabaseOptions & {
    register?: boolean;
    onMigrationWarning?: (warning: string) => void;
    /** Finish only the declared version step; ordinary admission owns additive repairs. */
    versionMigrationOnly?: boolean;
    integrityCheck?: "quick" | "full";
  },
): SqliteIntegrityOperation<void> {
  const agentId = normalizeAgentId(options.agentId);
  const databaseOptions = { ...options, agentId };
  // The opened file owns its identity; lexical resolution can change a symlink/.. locator.
  const pathname = db.location() ?? resolveNoxilAgentSqlitePath(databaseOptions);
  // The version prelude already revoked and verified this source under the same custody.
  if (!options.versionMigrationOnly) {
    revokeSqliteDatabaseAdmissions(db);
  }
  // Historical non-STRICT values need repair before version readers decode metadata.
  if (
    getNoxilDatabaseMaintenanceScope()?.ownsSchemaMaintenance &&
    maintenanceLease.agentDatabaseMaintenanceAuthority.getStore()
  ) {
    const normalizationVersion = readSqliteUserVersion(db);
    if (normalizationVersion > 0 && normalizationVersion < NOXIL_AGENT_SCHEMA_VERSION) {
      maintenanceLease.assertAgentDatabaseMaintenanceAuthority();
      normalizeSqliteText(db);
    }
  }
  assertExistingAgentSchemaOwner(readExistingAgentSchemaMeta(db), agentId, pathname);
  const version = assertSupportedAgentSchemaVersion(db, pathname);
  if (version < NOXIL_AGENT_SCHEMA_VERSION) {
    assertSupportedAgentMigrationSchemas(db, pathname, version);
  }
  const deletionFence =
    databaseOptions.register === true &&
    isPersistentNoxilAgentDatabasePath(pathname, databaseOptions.env)
      ? agentDeletion.prepareAgentDeletionPathFence(
          { agentId, path: pathname },
          { env: databaseOptions.env },
          "maintenance",
        )
      : undefined;
  const withRegistrationFence = <T>(run: () => T): T => {
    if (!deletionFence) {
      return run();
    }
    return runNoxilStateWriteTransaction(
      (database) => {
        const leaseFence = maintenanceLease.agentDatabaseMaintenanceAuthority
          .getStore()
          ?.authority.holdWriteFence?.(database.db);
        assertAgentDeletionRecoveryAllowsMutation(database, pathname);
        agentDeletion.assertAgentDeletionPathFence(database, deletionFence);
        const result = run();
        const warning = leaseFence?.renew();
        if (warning) {
          const message = `Agent ${agentId}: ${warning}`;
          agentDbLog.warn(message);
          options.onMigrationWarning?.(message);
        }
        return result;
      },
      { env: databaseOptions.env, initializationAgentPaths: [pathname] },
    );
  };
  // Check admission now; hold shared state only for commit so maintenance heartbeats can run.
  withRegistrationFence(() => undefined);
  if (db.location() && !options.versionMigrationOnly) {
    maintenanceAuthority.invalidateNoxilAgentDatabaseIntegrityBeforeMutation(pathname);
  }
  ensureNoxilAgentDatabasePermissions(pathname, databaseOptions);
  setSqliteBusyTimeout(db, NOXIL_SQLITE_BUSY_TIMEOUT_MS);
  assertSupportedAgentSchemaVersion(db, pathname);
  assertExistingAgentSchemaOwner(readExistingAgentSchemaMeta(db), agentId, pathname);
  const withIntegrityMutation: AgentSchemaMutationGuard = (run) =>
    deletionFence
      ? runSqliteImmediateTransactionSync(db, run, {
          databaseLabel: pathname,
          operationLabel: "agent.schema.integrity",
          withCommit: withRegistrationFence,
        })
      : run();
  // The version-phase owner admitted every selected database before its scoped
  // checkpoint, under the same Doctor custody retained through this write.
  if (!options.versionMigrationOnly && readSqliteUserVersion(db) !== AGENT_MEDIA_SCHEMA_VERSION) {
    const integrity = agentDatabaseIntegrityBeforeMutationSteps(db, agentId, pathname, {
      integrityCheck: options.integrityCheck,
    });
    try {
      let step = withIntegrityMutation(() => integrity.next());
      while (!step.done) {
        let failure: { error: unknown } | undefined;
        try {
          yield step.value;
        } catch (error) {
          failure = { error };
        }
        // Resuming integrity can repair indexes before the outer schema phase runs.
        step = withIntegrityMutation(() =>
          failure ? integrity.throw(failure.error) : integrity.next(),
        );
      }
    } finally {
      integrity.return(false);
    }
  }
  configureSqlitePreSchemaPragmas(db, { busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS });
  ensureAgentSchema(
    db,
    agentId,
    pathname,
    NOXIL_AGENT_SCHEMA_VERSION,
    withRegistrationFence,
    options.onMigrationWarning,
    options.versionMigrationOnly,
    options.integrityCheck,
  );
  if (options.versionMigrationOnly) {
    return;
  }
  ensureNoxilAgentDatabasePermissions(pathname, databaseOptions);
  const admittedDb = admitNoxilAgentDatabaseSchema(db, { agentId, path: pathname });
  if (databaseOptions.register === true) {
    registerNoxilAgentDatabase({
      agentId,
      path: pathname,
      env: options.env,
      admittedDb,
      schemaVersion: readSqliteUserVersion(db),
    });
  }
}

export { ensureAgentSchema as ensureNoxilAgentSchema };
