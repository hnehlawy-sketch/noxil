import { createLazyRuntimeModule } from "noxil/plugin-sdk/lazy-runtime";
import { resolveRuntimeWorkerUrl } from "noxil/plugin-sdk/process-runtime";
import {
  openNoxilAgentSqliteWorkerStoreV2,
  resolveNoxilAgentSqlitePath,
  type NoxilAgentDatabaseExecution,
  type SqliteWorkerStore,
} from "noxil/plugin-sdk/sqlite-runtime";
import type {
  MemoryEntryOriginBinding,
  MemoryEntryOriginOperations,
} from "./memory-entry-origins-task.js";
import { withMemoryIndexGeneration } from "./memory/manager-index-generation-lease.js";

const loadEntrypoints = createLazyRuntimeModule(
  () => import("./memory/manager-cpu-entrypoints.js"),
);

/** Keep Forget's retained executor current across replans and every worker grant. */
export async function withMemoryForgetWorker<T>(
  options: Parameters<typeof openNoxilAgentSqliteWorkerStoreV2>[0],
  execution: NoxilAgentDatabaseExecution,
  input: Extract<MemoryEntryOriginBinding, { kind: "forget" }>,
  operation: (scope: Pick<SqliteWorkerStore<MemoryEntryOriginOperations>, "execute">) => Promise<T>,
): Promise<T> {
  const { memoryCpuProcessEntrypoints } = await loadEntrypoints();
  const assertCurrent = () => execution.assertCurrent();
  const worker = await openNoxilAgentSqliteWorkerStoreV2<MemoryEntryOriginOperations>(
    options,
    { version: 2, assertCurrent },
    {
      moduleUrl: resolveRuntimeWorkerUrl(memoryCpuProcessEntrypoints.entryOrigins),
      input,
    },
  );
  try {
    await worker.prepare();
    return await withMemoryIndexGeneration(
      resolveNoxilAgentSqlitePath(options),
      "mutation",
      () => worker.run(operation, assertCurrent),
    );
  } finally {
    await worker.close();
  }
}
