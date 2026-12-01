import { createSqliteWorkerWriteAdmission } from "../infra/sqlite-worker-store.js";
import { normalizeAgentId } from "../routing/session-key.js";
import { withAgentProvenancePublication } from "./agent-provenance-publication.js";
import type { AgentCreatedVia, AgentProvenance } from "./agent-provenance.types.js";
import { executeExistingNoxilStateRead } from "./noxil-state-db-readonly.js";
import type { NoxilStateDatabaseOptions } from "./noxil-state-db.js";
import { captureNoxilStateWorkerContext } from "./noxil-state-worker-context.js";

export type { AgentCreatedVia, AgentProvenance } from "./agent-provenance.types.js";

type AgentProvenanceOptions = NoxilStateDatabaseOptions & { nowMs?: number };

export async function recordAgentProvenance(
  agentId: string,
  provenance: { createdVia: AgentCreatedVia; creatorAgentId?: string },
  options: AgentProvenanceOptions = {},
): Promise<void> {
  const context = captureNoxilStateWorkerContext({
    ...options,
    path: options.database?.path ?? options.path,
  });
  const input = {
    agentId: normalizeAgentId(agentId),
    createdVia: provenance.createdVia,
    creatorAgentId: provenance.creatorAgentId ? normalizeAgentId(provenance.creatorAgentId) : null,
    createdAtMs: options.nowMs ?? Date.now(),
  };
  const { runNoxilStateWorkerOperation } = await import("./noxil-state-worker-store.js");
  await runNoxilStateWorkerOperation(
    context,
    (scope) => scope.execute({ type: "agentProvenance.record", input }),
    {
      createAdmission: withAgentProvenancePublication(
        createSqliteWorkerWriteAdmission(context.admission.assertCurrent, [
          context.admission.databasePath,
        ]),
        context,
      ),
    },
  );
}

type AgentProvenanceReadOptions = Pick<NoxilStateDatabaseOptions, "env" | "path">;
const DISPLAY_PROVENANCE_BATCH_SIZE = 256;

/** Read provenance for the selected presentation roster in bounded worker batches. */
export async function readAgentProvenanceForDisplay(
  agentIds: readonly string[],
  options: AgentProvenanceReadOptions = {},
): Promise<AgentProvenance[]> {
  if (agentIds.length === 0) {
    return [];
  }
  const context = captureNoxilStateWorkerContext(options);
  const requestedIds = agentIds.map(normalizeAgentId);
  const records: AgentProvenance[] = [];
  // Canonical IDs are bounded; chunking keeps roster growth below broker input
  // admission limits while preserving caller order and the first read error.
  for (let offset = 0; offset < requestedIds.length; offset += DISPLAY_PROVENANCE_BATCH_SIZE) {
    const batch = await executeExistingNoxilStateRead(
      { path: context.admission.databasePath, env: context.environment },
      {
        type: "agentProvenance.readBatch",
        input: { agentIds: requestedIds.slice(offset, offset + DISPLAY_PROVENANCE_BATCH_SIZE) },
      },
      { context, current: true },
    );
    context.admission.assertCurrent();
    records.push(...(batch?.records ?? []));
  }
  return records;
}

export async function listAgentProvenance(
  options: AgentProvenanceReadOptions = {},
): Promise<AgentProvenance[]> {
  const context = captureNoxilStateWorkerContext(options);
  const reply = await executeExistingNoxilStateRead(
    { path: context.admission.databasePath, env: context.environment },
    { type: "agentProvenance.list", input: undefined },
    { context, current: true },
  );
  context.admission.assertCurrent();
  return reply?.records ?? [];
}
