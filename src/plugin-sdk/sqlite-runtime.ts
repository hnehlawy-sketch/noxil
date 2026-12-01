// Narrow SQLite schema, path, and transaction helpers for first-party runtime.

export type { Generated, Selectable } from "kysely";
export { runQueuedStoreWrite, type StoreWriterQueue } from "../shared/store-writer-queue.js";
export { hasSqliteWorkerOutcomeUnknown } from "../infra/sqlite-worker-contract.js";
export { isSqliteSnapshotCapacityError } from "../infra/sqlite-snapshot-capacity-error.js";
export {
  openSqliteWorkerStore,
  runSqliteWorkerStoreOperation,
  runSqliteWorkerStoreWrite,
  SqliteWorkerError,
  type SqliteWorkerBackend,
  type SqliteWorkerCommand,
  type SqliteWorkerOperations,
  type SqliteWorkerStore,
} from "../infra/sqlite-worker-store.js";
export { requestSqliteWorkerOperationAdmission } from "../infra/sqlite-worker-operation-admission.js";
export {
  readSqliteDatabaseScopedWriteTokenForPath,
  readSqliteDatabaseWriteTokenForPath,
  retireSqliteDatabaseAdmissionForPath,
} from "../infra/sqlite-database-admission.js";
export {
  openNoxilAgentSqliteWorkerStore,
  openNoxilAgentSqliteWorkerStoreV2,
  type NoxilAgentSqliteWorkerStore,
  type NoxilAgentSqliteWorkerAuthorityV2,
  type NoxilAgentSqliteWorkerStoreV2,
} from "../state/noxil-agent-worker-store.js";

export {
  ensureNoxilAgentDatabaseSchema,
  resolveNoxilAgentSqlitePath,
} from "../state/noxil-agent-db.js";
export { withNoxilAgentDatabaseReadOnly } from "../state/noxil-agent-db-readonly.js";
export { withFreshNoxilAgentDatabaseReadOnly } from "../state/noxil-agent-db-readonly-open.js";
export { readNoxilAgentDatabaseIdentity } from "../state/noxil-agent-db-identity.js";
export {
  captureNoxilAgentDatabaseExecution,
  supportsNoxilAgentDatabaseExecution,
} from "../state/noxil-agent-execution.js";
export type { NoxilAgentDatabaseExecution } from "../state/noxil-agent-execution-contract.js";
export { assertNoxilAgentDatabaseForMaintenance } from "../state/noxil-agent-db-maintenance.js";
export { ensureNoxilAgentStandingIntentsSchema } from "../state/noxil-agent-standing-intents-schema.js";
export {
  compileSqliteQueryBindings,
  enableNodeSqliteKyselyStatementCache,
  sqliteStringSet,
} from "../infra/kysely-sync.js";
export { resolveExistingSqliteFileUri } from "../infra/node-sqlite.js";
export { withSqliteReadOnlyInspection } from "../infra/sqlite-maintenance-inspection.js";
export {
  prepareSqliteReadOnlyLocation,
  prepareSqliteReadOnlyLocationSync,
  startSqliteReadOnlyLocationAsync,
} from "../infra/sqlite-snapshot-source.js";
export { assertTransactionUsable } from "../infra/sqlite-transaction.js";
export {
  borrowNoxilAgentDatabase,
  executeSqliteQuerySync,
  executeSqliteQueryTakeFirstSync,
  getNodeSqliteKysely,
  iterateSqliteQuerySync,
  openNodeSqliteDatabase,
  openNoxilAgentDatabase,
  prepareSqliteQuerySync,
  runNoxilAgentWriteAdmission,
  runSqliteImmediateTransaction,
  runSqliteImmediateTransactionSync,
  withNoxilAgentDatabaseAsync,
  withNoxilAgentDatabaseWrite,
} from "./sqlite-runtime-legacy.js";
export { tableExists } from "../state/noxil-state-db-schema-helpers.js";
