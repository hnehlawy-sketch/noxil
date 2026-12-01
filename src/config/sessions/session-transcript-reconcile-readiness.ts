import { createAbortError } from "../../infra/abort-signal.js";
import { withNoxilAgentDatabaseReadOnly } from "../../state/noxil-agent-db-readonly.js";
import { isAgentDatabaseClosing } from "../../state/noxil-agent-db-resources.js";
import {
  resolveNoxilAgentSqlitePath,
  type NoxilAgentDatabaseOptions,
} from "../../state/noxil-agent-db.js";
import {
  captureNoxilAgentDatabaseExecutionAsync,
  supportsNoxilAgentDatabaseExecution,
} from "../../state/noxil-agent-execution.js";
import { sessionTranscriptIndexNeedsReconcile } from "./session-transcript-index.js";
import { withSessionHistoryWorkerDatabase } from "./session-transcript-worker-runtime.js";

export type SessionTranscriptReconcileParams = NoxilAgentDatabaseOptions & {
  preferredSessionId?: string;
  assertCurrent?: () => void;
  signal?: AbortSignal;
};

export type PreparedReconcileParams = SessionTranscriptReconcileParams & {
  env: NodeJS.ProcessEnv;
};
export function prepareReconcileParams(
  params: SessionTranscriptReconcileParams,
): PreparedReconcileParams {
  const path = resolveNoxilAgentSqlitePath(params);
  // Deferred work retains the state owner selected before scheduling or admission.
  return {
    ...params,
    path,
    env: { ...(params.env ?? process.env) },
  };
}

/** Observe readiness without rebuilding or sweeping projections. */
export async function readSessionTranscriptProjectionStatus(
  databaseOptions: PreparedReconcileParams,
  sessionId: string,
  abortSignal?: AbortSignal,
): Promise<boolean> {
  if (supportsNoxilAgentDatabaseExecution(databaseOptions)) {
    const closing = isAgentDatabaseClosing({
      agentId: databaseOptions.agentId,
      path: resolveNoxilAgentSqlitePath(databaseOptions),
    });
    if (closing) {
      if (abortSignal?.aborted) {
        throw createAbortError("Operation aborted", { cause: abortSignal.reason });
      }
      // Readiness is best effort during retirement; the close caller owns settlement.
      return false;
    }
    const execution = await captureNoxilAgentDatabaseExecutionAsync(databaseOptions);
    try {
      execution.assertCurrent();
      return await withSessionHistoryWorkerDatabase(databaseOptions, (owner) =>
        owner.readProjectionStatus({ env: databaseOptions.env, sessionId }, abortSignal),
      );
    } finally {
      await execution.release();
    }
  }
  const pending = withNoxilAgentDatabaseReadOnly(
    ({ db }) => sessionTranscriptIndexNeedsReconcile(db, sessionId),
    databaseOptions,
  );
  return pending.found && pending.value;
}
