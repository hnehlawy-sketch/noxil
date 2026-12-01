import type { DatabaseSync } from "node:sqlite";
import { isPromiseLike } from "@noxil/normalization-core/promise-like";
import { cloneEnvWithPlatformSemantics } from "../config/config-env-vars.js";
import { resolveStateDir } from "../config/state-dir.js";
import { assertExistingDatabaseIdentity } from "../infra/sqlite-worker-identity.js";
import { waitForAgentDatabaseWriteAdmission } from "./agent-database-preparation-context.js";
import { retainAgentDatabase } from "./noxil-agent-db-borrower.js";
import type {
  NoxilAgentDatabase,
  NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import { readNoxilAgentDatabaseIdentity } from "./noxil-agent-db-identity.js";
import {
  getNoxilAgentDatabaseIfOpen,
  withNoxilAgentDatabaseRuntime,
} from "./noxil-agent-db.js";
import { resolveNoxilAgentSqlitePath } from "./noxil-agent-db.paths.js";
import { runNoxilAgentWriteAdmission } from "./noxil-agent-write-admission.js";

/** Admit a synchronous mutation without blocking a reclamation worker's parent callback. */
export async function withNoxilAgentDatabaseWrite<T>(
  inputOptions: NoxilAgentDatabaseOptions,
  operation: (database: NoxilAgentDatabase) => T,
  expectedDatabase?: DatabaseSync,
  signal?: AbortSignal,
): Promise<T> {
  const options = {
    ...inputOptions,
    env: cloneEnvWithPlatformSemantics(inputOptions.env ?? process.env),
  };
  // Relative paths and legacy-root discovery must not retarget a queued operation.
  options.env.NOXIL_STATE_DIR = resolveStateDir(options.env);
  const pathname = resolveNoxilAgentSqlitePath(options);
  options.path = pathname;
  const preparation = waitForAgentDatabaseWriteAdmission(options.agentId, {
    env: options.env,
    signal,
  });
  if (preparation) {
    await preparation;
  }
  const run = async (database: NoxilAgentDatabase): Promise<T> => {
    const { identity, birthtime } = readNoxilAgentDatabaseIdentity(database);
    assertExistingDatabaseIdentity(pathname, `file:${identity}`, birthtime);
    const result = operation(database);
    if (isPromiseLike(result)) {
      // A malformed callback must not leave an admitted tail writing after the
      // queue is released, even though asynchronous mutations are unsupported.
      await result;
      throw new Error("Agent database write callbacks must remain synchronous");
    }
    return result;
  };
  return runNoxilAgentWriteAdmission(
    options,
    async (_identity, assertCurrent) => {
      if (!expectedDatabase) {
        return await withNoxilAgentDatabaseRuntime(options, run, assertCurrent);
      }
      const database = getNoxilAgentDatabaseIfOpen(options);
      if (!database || database.db !== expectedDatabase || !expectedDatabase.isOpen) {
        throw new Error("Borrowed agent database closed or changed before write admission");
      }
      const release = retainAgentDatabase(expectedDatabase);
      try {
        // Handle identity is not permission: the caller checks its live manager
        // and run authority in operation, after this wait and before mutation.
        return await run(database);
      } finally {
        release();
      }
    },
    true,
    undefined,
    signal,
  );
}
