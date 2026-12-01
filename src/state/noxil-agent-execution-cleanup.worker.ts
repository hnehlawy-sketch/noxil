import type { SqliteWorkerCommand } from "../infra/sqlite-worker-contract.js";
import { requestSqliteWorkerOperationAdmission } from "../infra/sqlite-worker-operation-admission.js";
import { releaseExitedNoxilAgentDatabaseLeaseInDatabase } from "./noxil-agent-db-lease-rows.js";
import { requireNoxilStateDatabaseIdentity } from "./noxil-state-db-cache.js";
import type { NoxilStateDatabase } from "./noxil-state-db-contract.js";
import { runNoxilStateWriteTransaction } from "./noxil-state-db.js";
import type { NoxilStateWorkerCleanupOperations } from "./noxil-state-worker-contract.js";

export function executeAgentDatabaseCleanupCommand(
  command: SqliteWorkerCommand<
    Pick<NoxilStateWorkerCleanupOperations, "agentDatabases.releaseExitedLease">
  >,
  database: NoxilStateDatabase,
  env: NodeJS.ProcessEnv,
): void {
  runNoxilStateWriteTransaction(
    (current) => {
      if (
        current.path !== command.input.sharedStatePath ||
        requireNoxilStateDatabaseIdentity(current).key !== command.input.sharedStateIdentity
      ) {
        throw new Error("Retired agent cleanup cannot adopt a replacement shared database");
      }
      releaseExitedNoxilAgentDatabaseLeaseInDatabase(
        current.db,
        command.input,
        command.input.outcome,
        () =>
          requestSqliteWorkerOperationAdmission({
            stage: "prepare",
            facts: "agent-integrity-invalidated",
          }),
      );
    },
    { database, path: database.path, env },
  );
}
