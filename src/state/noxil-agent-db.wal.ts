import { createSessionWorkerExecutionSource } from "../config/sessions/session-worker-execution-source.js";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import { registerSqliteWalWorkerMaintenance } from "../infra/sqlite-wal-write-admission.js";
import { retainAgentDatabase } from "./noxil-agent-db-borrower.js";
import type { NoxilAgentDatabase } from "./noxil-agent-db-contract.js";
import { readNoxilAgentDatabaseIdentity } from "./noxil-agent-db-identity.js";
import { agentDatabaseLifecycle } from "./noxil-agent-db-lifecycle.js";
import { registerNoxilAgentDatabaseAsyncResource } from "./noxil-agent-db-resources.js";
import { runNoxilAgentWorkerWrite } from "./noxil-agent-write-admission.js";

/** Keep the published timer's exact native owner pinned through worker settlement. */
export function registerNoxilAgentWalMaintenance(
  database: NoxilAgentDatabase,
  env: NodeJS.ProcessEnv,
): void {
  if (isPostgresSqlConnection(database.db)) {
    return;
  }
  const options = { agentId: database.agentId, path: database.path, env };
  const identity = readNoxilAgentDatabaseIdentity(database);
  const expectedIdentity = {
    kind: "file" as const,
    physicalIdentity: identity.identity,
    birthtime: identity.birthtime,
    nativeLocation: identity.filename,
  };
  const controller = new AbortController();
  let pending: Promise<unknown> | undefined;
  let unregister: (() => void) | undefined;
  const cancel = () => {
    controller.abort();
  };
  const assertCurrent = () => {
    controller.signal.throwIfAborted();
    if (agentDatabaseLifecycle.databases.get(database.path) !== database || !database.db.isOpen) {
      throw new Error("Agent WAL maintenance owner changed");
    }
  };
  registerSqliteWalWorkerMaintenance(
    database.db,
    async (request) => {
      if (controller.signal.aborted) {
        return undefined;
      }
      const release = retainAgentDatabase(database.db);
      const active = runNoxilAgentWorkerWrite(
        options,
        async () => {
          assertCurrent();
          unregister = registerNoxilAgentDatabaseAsyncResource({
            ...options,
            revoke: cancel,
            async close() {
              cancel();
              await pending?.catch(() => {});
            },
          });
          const { captureNoxilAgentDatabaseExecution } =
            await import("./noxil-agent-execution.js");
          assertCurrent();
          const execution = captureNoxilAgentDatabaseExecution(options, { expectedIdentity });
          try {
            const result = await execution.runExisting(
              createSessionWorkerExecutionSource(
                assertCurrent,
                "Agent WAL maintenance authority expired",
              ),
              (worker) => worker.execute({ type: "database.walMaintenance", input: request }),
            );
            assertCurrent();
            execution.assertCurrent();
            return result;
          } finally {
            await execution.release();
          }
        },
        undefined,
        controller.signal,
      );
      pending = active;
      try {
        return await active;
      } finally {
        release();
        pending = undefined;
        unregister?.();
        unregister = undefined;
      }
    },
    cancel,
  );
}
