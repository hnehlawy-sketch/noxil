import { parseProviderModelRef } from "@noxil/model-catalog-core/model-catalog-refs";
import {
  listAgentEntries,
  resolveAgentConfig,
  toAgentEntriesRecord,
} from "../../agents/agent-scope.js";
import type { NoxilConfig } from "../../config/types.noxil.js";
import { normalizeAgentId } from "../../routing/session-key.js";

/** Per-agent model fallback chain (provider/model ids). Stored on the agent config entry's model object. */
export type NoxilFallbackChain = {
  primary: string;
  fallbacks: string[];
};

export const MAX_FALLBACK_ID_CHARS = 512;
export const MAX_FALLBACKS = 16;

export class NoxilFallbackError extends Error {
  constructor(
    readonly code: "invalid_params" | "not_found",
    message: string,
  ) {
    super(message);
  }
}

function normalizeRef(value: unknown, field: string): string {
  if (typeof value !== "string") {
    throw new NoxilFallbackError("invalid_params", `${field} must be a provider/model string`);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_FALLBACK_ID_CHARS || parseProviderModelRef(trimmed) === null) {
    throw new NoxilFallbackError(
      "invalid_params",
      `${field} must be a provider/model id (max ${MAX_FALLBACK_ID_CHARS} chars)`,
    );
  }
  return trimmed;
}

/** Validate noxil.fallbacks.set params. Throws NoxilFallbackError. */
export function parseFallbackChainParams(
  params: unknown,
): { agentId: string } & NoxilFallbackChain {
  const p = (params ?? {}) as Record<string, unknown>;
  const rawAgentId = typeof p.agentId === "string" ? p.agentId.trim() : "";
  if (!rawAgentId) {
    throw new NoxilFallbackError("invalid_params", "agentId required");
  }
  const primary = normalizeRef(p.primary, "primary");
  if (!Array.isArray(p.fallbacks)) {
    throw new NoxilFallbackError("invalid_params", "fallbacks must be an array of provider/model ids");
  }
  if (p.fallbacks.length > MAX_FALLBACKS) {
    throw new NoxilFallbackError("invalid_params", `at most ${MAX_FALLBACKS} fallbacks`);
  }
  const fallbacks = p.fallbacks.map((value, index) => normalizeRef(value, `fallbacks[${index}]`));
  if (new Set(fallbacks).size !== fallbacks.length) {
    throw new NoxilFallbackError("invalid_params", "duplicate model in fallbacks");
  }
  if (fallbacks.includes(primary)) {
    throw new NoxilFallbackError("invalid_params", "primary repeated in fallbacks");
  }
  return { agentId: rawAgentId, primary, fallbacks };
}

export function noxilAgentExists(cfg: NoxilConfig, agentId: string): boolean {
  const id = normalizeAgentId(agentId);
  return listAgentEntries(cfg).some((entry) => normalizeAgentId(entry.id) === id);
}

/** Effective chain for one agent: its own model override, else the roster defaults. */
export function readFallbackChain(
  cfg: NoxilConfig,
  agentId: string,
): { primary: string | null; fallbacks: string[] } {
  const model = resolveAgentConfig(cfg, agentId)?.model ?? cfg.agents?.defaults?.model;
  if (typeof model === "string") {
    const primary = model.trim();
    return { primary: primary ? primary : null, fallbacks: [] };
  }
  if (model && typeof model === "object") {
    const primary = typeof model.primary === "string" ? model.primary.trim() : "";
    const fallbacks = Array.isArray(model.fallbacks)
      ? model.fallbacks.filter((v): v is string => typeof v === "string" && v.trim() !== "")
      : [];
    return { primary: primary ? primary : null, fallbacks };
  }
  return { primary: null, fallbacks: [] };
}

/**
 * Set one configured agent's model to the object form {primary, fallbacks}, in place on a config draft.
 * Mirrors applyAgentConfig's roster handling (entries record, explicit ownership) without touching
 * the upstream string-only model update path. Throws NoxilFallbackError("not_found") for unknown agents.
 */
export function applyFallbackChain(
  draft: NoxilConfig,
  agentId: string,
  chain: NoxilFallbackChain,
): void {
  const list = listAgentEntries(draft);
  const id = normalizeAgentId(agentId);
  const index = list.findIndex((entry) => normalizeAgentId(entry.id) === id);
  if (index < 0) {
    throw new NoxilFallbackError("not_found", `agent "${agentId}" not found`);
  }
  const nextList = [...list];
  nextList[index] = {
    ...list[index]!,
    model: { primary: chain.primary, fallbacks: [...chain.fallbacks] },
  };
  const { ownership: _ownership, ...agentsConfig } = draft.agents ?? {};
  draft.agents = {
    ...agentsConfig,
    ...(nextList.length > 1 ? { ownership: "explicit" as const } : {}),
    entries: toAgentEntriesRecord(nextList),
  };
}
