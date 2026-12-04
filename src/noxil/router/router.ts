import { chatComplete, generateImage, NoxilDriverError, type NoxilChatMessage, type NoxilDriverResult } from "./drivers.js";
import type { NoxilCapability, NoxilProviderRecord, NoxilProviderRegistry } from "./registry.js";

/**
 * Smart model router: given a capability, pick enabled providers cheapest-first
 * (costTier 0 = local/free wins), try them in order, fall back automatically on
 * failure, and report every attempt transparently.
 */

export type NoxilRouteCandidate = { providerId: string; driver: string; model: string; costTier: number; local: boolean };

export class NoxilRouterError extends Error {
  readonly code: "no_capable_provider" | "all_failed" | "invalid_params";
  readonly attempts?: NoxilRouteAttempt[];
  constructor(code: NoxilRouterError["code"], message: string, attempts?: NoxilRouteAttempt[]) {
    super(message);
    this.code = code;
    if (attempts) this.attempts = attempts;
  }
}

export type NoxilRouteAttempt = { providerId: string; model: string; ok: boolean; error?: string; errorCode?: string; latencyMs: number };

/** Ordered candidates for a capability: enabled, has a model for it, cheapest first, locals before paid at equal cost. */
export function routeCandidates(
  registry: NoxilProviderRegistry,
  capability: NoxilCapability,
  opts?: { provider?: string; maxCostTier?: number },
): NoxilRouteCandidate[] {
  let providers = registry.list().filter((p) => p.enabled && (p.models[capability]?.length ?? 0) > 0);
  if (opts?.provider) providers = providers.filter((p) => p.id === opts.provider);
  if (opts?.maxCostTier !== undefined) providers = providers.filter((p) => p.costTier <= opts.maxCostTier!);
  return providers
    .toSorted((a, b) => a.costTier - b.costTier || a.label.localeCompare(b.label))
    .map((p) => ({ providerId: p.id, driver: p.driver, model: p.models[capability]![0]!, costTier: p.costTier, local: p.costTier === 0 }));
}

export type NoxilRouterDeps = {
  registry: NoxilProviderRegistry;
  /** Resolve a provider's API key from the key manager. Null = no key (only valid for local drivers). */
  resolveKey: (keyProvider: string) => Promise<string | null>;
  /** Optional reordering of text candidates (ELITE AI: user priority, then strongest-first). Default keeps cheapest-first. */
  order?: (candidates: NoxilRouteCandidate[]) => NoxilRouteCandidate[];
  /** Test seam: override the actual provider call. */
  callChat?: (provider: NoxilProviderRecord, apiKey: string | null, model: string, messages: readonly NoxilChatMessage[]) => Promise<NoxilDriverResult>;
};

export type NoxilRouterCompleteResult = NoxilDriverResult & { providerId: string; attempts: NoxilRouteAttempt[] };

/** Transient failures fall through to the next candidate; auth failures also fall through (another provider may work). */
export async function completeWithFallback(
  deps: NoxilRouterDeps,
  request: { messages: readonly NoxilChatMessage[]; provider?: string; maxCostTier?: number; maxTokens?: number },
): Promise<NoxilRouterCompleteResult> {
  if (!request.messages.length || request.messages.some((m) => typeof m.content !== "string" || !m.content)) {
    throw new NoxilRouterError("invalid_params", "messages must be a non-empty array of {role, content}");
  }
  const base = routeCandidates(deps.registry, "text", { ...(request.provider ? { provider: request.provider } : {}), ...(request.maxCostTier !== undefined ? { maxCostTier: request.maxCostTier } : {}) });
  const candidates = deps.order ? deps.order(base) : base;
  if (candidates.length === 0) {
    throw new NoxilRouterError("no_capable_provider", request.provider ? `provider "${request.provider}" has no enabled text model` : "no enabled provider has a text model");
  }
  const attempts: NoxilRouteAttempt[] = [];
  for (const c of candidates) {
    const provider = deps.registry.get(c.providerId);
    if (!provider) continue;
    const started = Date.now();
    try {
      const apiKey = provider.keyProvider ? await deps.resolveKey(provider.keyProvider) : null;
      if (provider.keyProvider && apiKey === null) {
        attempts.push({ providerId: c.providerId, model: c.model, ok: false, error: "key not found in key manager", errorCode: "auth", latencyMs: Date.now() - started });
        continue;
      }
      const call = deps.callChat ?? ((p, k, m, msgs) => chatComplete(p, k, m, msgs, { ...(request.maxTokens ? { maxTokens: request.maxTokens } : {}) }));
      const result = await call(provider, apiKey, c.model, request.messages);
      attempts.push({ providerId: c.providerId, model: c.model, ok: true, latencyMs: Date.now() - started });
      return { ...result, providerId: c.providerId, attempts };
    } catch (e) {
      const err = e as Error;
      attempts.push({
        providerId: c.providerId, model: c.model, ok: false,
        error: err.message.slice(0, 300),
        ...(e instanceof NoxilDriverError ? { errorCode: e.code } : {}),
        latencyMs: Date.now() - started,
      });
    }
  }
  throw new NoxilRouterError("all_failed", `all ${candidates.length} provider(s) failed`, attempts);
}

export async function generateWithFallback(
  deps: NoxilRouterDeps,
  request: { capability: Exclude<NoxilCapability, "text">; prompt: string; provider?: string; size?: string },
): Promise<{ images?: Array<{ b64?: string; url?: string }>; providerId: string; model: string; attempts: NoxilRouteAttempt[] }> {
  if (!request.prompt.trim()) throw new NoxilRouterError("invalid_params", "prompt is required");
  const candidates = routeCandidates(deps.registry, request.capability, { ...(request.provider ? { provider: request.provider } : {}) });
  if (candidates.length === 0) throw new NoxilRouterError("no_capable_provider", `no enabled provider has a ${request.capability} model`);
  const attempts: NoxilRouteAttempt[] = [];
  for (const c of candidates) {
    const provider = deps.registry.get(c.providerId);
    if (!provider) continue;
    const started = Date.now();
    try {
      const apiKey = provider.keyProvider ? await deps.resolveKey(provider.keyProvider) : null;
      if (request.capability !== "image") {
        throw new NoxilDriverError("not_implemented", `${request.capability} generation is a declared slot; no driver implements it yet`);
      }
      const result = await generateImage(provider, apiKey, c.model, request.prompt, { ...(request.size ? { size: request.size } : {}) });
      attempts.push({ providerId: c.providerId, model: c.model, ok: true, latencyMs: Date.now() - started });
      return { images: result.images, providerId: c.providerId, model: result.model, attempts };
    } catch (e) {
      const err = e as Error;
      attempts.push({ providerId: c.providerId, model: c.model, ok: false, error: err.message.slice(0, 300), ...(e instanceof NoxilDriverError ? { errorCode: e.code } : {}), latencyMs: Date.now() - started });
      if (e instanceof NoxilDriverError && e.code === "not_implemented") continue;
    }
  }
  throw new NoxilRouterError("all_failed", `all ${candidates.length} provider(s) failed`, attempts);
}
