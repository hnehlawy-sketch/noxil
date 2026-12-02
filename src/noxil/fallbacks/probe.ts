import { parseProviderModelRef } from "@noxil/model-catalog-core/model-catalog-refs";
import { resolveAgentDir, resolveAgentWorkspaceDir } from "../../agents/agent-scope.js";
import { runAuthProbes } from "../../commands/models/list.probe.js";
import type { NoxilConfig } from "../../config/types.noxil.js";

/** One row of noxil.fallbacks.test: did this chain entry answer a live probe. */
export type NoxilFallbackProbeRow = {
  id: string;
  ok: boolean;
  error?: string;
  ms: number;
};

/** Plain-words probe failures, same wording as the models.probe UI surface. */
const PROBE_ERROR_MESSAGES: Record<string, string> = {
  auth: "Authentication failed.",
  rate_limit: "The provider rate limit was reached.",
  billing: "The provider reported a billing problem.",
  timeout: "The connection timed out.",
  format: "The provider rejected the model or request format.",
  no_model: "No model is available for this provider.",
  unknown: "The connection check failed.",
};

/**
 * Live-probe one chain entry through the same auth-probe engine models.probe uses
 * (src/gateway/server-methods/models-probe.ts), narrowed to this exact provider/model.
 * Never throws: a failed probe is a row, not a gateway error.
 */
export async function probeFallbackChainEntry(opts: {
  cfg: NoxilConfig;
  agentId: string;
  id: string;
  timeoutMs: number;
}): Promise<NoxilFallbackProbeRow> {
  const ref = parseProviderModelRef(opts.id);
  if (!ref) {
    return { id: opts.id, ok: false, error: "Not a provider/model id.", ms: 0 };
  }
  const started = Date.now();
  try {
    const summary = await runAuthProbes({
      cfg: opts.cfg,
      agentId: opts.agentId,
      agentDir: resolveAgentDir(opts.cfg, opts.agentId),
      workspaceDir: resolveAgentWorkspaceDir(opts.cfg, opts.agentId),
      providers: [ref.provider],
      modelCandidates: [opts.id],
      options: {
        provider: ref.provider,
        includeDirectKeys: true,
        timeoutMs: opts.timeoutMs,
        concurrency: 1,
      },
    });
    const row =
      summary.results.find((r) => r.model === opts.id) ??
      summary.results.find((r) => r.status === "ok") ??
      summary.results[0];
    if (!row) {
      return {
        id: opts.id,
        ok: false,
        error: "No check target available for this provider.",
        ms: Date.now() - started,
      };
    }
    return {
      id: opts.id,
      ok: row.status === "ok",
      ...(row.status === "ok"
        ? {}
        : { error: PROBE_ERROR_MESSAGES[row.status] ?? "The connection check failed." }),
      ms: row.latencyMs ?? Date.now() - started,
    };
  } catch {
    return { id: opts.id, ok: false, error: "The connection check failed.", ms: Date.now() - started };
  }
}
