// Noxil license + local provider key methods. Keys never leave the device and are never returned in full.
import { ErrorCodes, errorShape } from "../../../packages/gateway-protocol/src/index.js";
import {
  activateToken,
  getEntitlement,
  openKeyManager,
  probeProviderKey,
  toWire,
} from "../../noxil/service.js";
import { validProviderId } from "../../noxil/keys/keystore.js";
import { NOXIL_TEMPLATES, instantiateTemplate } from "../../noxil/templates/catalog.js";
import { listConnectors } from "../../noxil/connectors/catalog.js";
import { createSyncClient, NoxilSyncError, type NoxilSyncSecrets } from "../../noxil/sync/client.js";
import { checkForNoxilUpdate } from "../../noxil/update/check.js";
import { isFeatureGatingEnabled } from "../../noxil/gate.js";
import { resolveAgentWorkspaceDir, resolveDefaultAgentId } from "../../agents/agent-scope.js";
import { resolveConfiguredAgentIdOrRespondError } from "./agent-id-shared.js";
import * as ws from "../../noxil/workspace/ops.js";
import { getNoxilMemoryStore, memoryScopeForClient } from "../../noxil/memory/service.js";
import { recallMemories } from "../../noxil/memory/recall.js";
import * as mem from "../../noxil/memory/remember.js";
import { getNoxilProviderRegistry } from "../../noxil/router/service.js";
import { LOCAL_DRIVERS, NOXIL_CAPABILITIES, NoxilRegistryError, type NoxilCapability, type NoxilProviderRecord } from "../../noxil/router/registry.js";
import { completeWithFallback, generateWithFallback, routeCandidates, NoxilRouterError } from "../../noxil/router/router.js";
import { detectLocalProviders, embedTexts, listModels, NoxilDriverError, type NoxilChatMessage } from "../../noxil/router/drivers.js";
import { getNoxilRagStore, freeEmbedFn, freeQueryEmbed } from "../../noxil/rag/service.js";
import { NoxilRagError, type NoxilRagEmbedFn } from "../../noxil/rag/store.js";
import { cacheKey } from "../../noxil/cache/store.js";
import { getNoxilCacheStore } from "../../noxil/cache/service.js";
import { getNoxilEvalStore } from "../../noxil/evals/service.js";
import { runSuite } from "../../noxil/evals/runner.js";
import { NoxilEvalError } from "../../noxil/evals/store.js";
import { NOXIL_API_CONNECTORS, getApiConnector } from "../../noxil/connectors/registry.js";
import { getNoxilConnectorState } from "../../noxil/connectors/service.js";
import { verifyConnector, NoxilConnectorError } from "../../noxil/connectors/verify.js";
import { getNoxilAutonomyStore } from "../../noxil/autonomy/service.js";
import { NoxilAutonomyError } from "../../noxil/autonomy/store.js";
import { nextCronFire } from "../../noxil/autonomy/cron.js";
import { getNoxilUsageStore } from "../../noxil/usage/service.js";
import { probeHardware } from "../../noxil/engines/probe.js";
import { NoxilEngineError, validateLlamaCppSettings } from "../../noxil/engines/settings.js";
import { LLAMACPP_BASE_URL, llamaServerHealthy, llamaServerStatus, startLlamaServer, stopLlamaServer } from "../../noxil/engines/llamacpp.js";

/** Engine-side defaults for the settings screen diff (the UI compares against these, not guessed llama.cpp values).
 *  Only keys where Noxil's own behavior defines the default; everything else = key omitted = llama.cpp decides. */
const NOXIL_LLAMACPP_DEFAULTS = { ctxShift: true, contBatching: false, gpuLayers: 0 } as const;
import { fitScore, hfResolveUrl, hfSearchModels, NOXIL_CURATED_MODELS } from "../../noxil/models/store.js";
import { getNoxilModelInstalls } from "../../noxil/models/service.js";
import { CUSTOM_PROVIDER_DRAFT, getProviderPreset, NOXIL_PROVIDER_PRESETS } from "../../noxil/router/presets.js";
import { getNoxilPairingStore } from "../../noxil/pairing/service.js";
import { NoxilPairingError, pairingQrPayload } from "../../noxil/pairing/store.js";
import { getNoxilChannelsStore } from "../../noxil/channels/service.js";
import { eliteOrder, parseEliteConfig, NoxilEliteError } from "../../noxil/elite/elite.js";
import { getNoxilEliteStore } from "../../noxil/elite/service.js";
import { getNoxilNotices } from "../../noxil/notices/service.js";
import { getNoxilPaymentApprovals } from "../../noxil/payments/service.js";
import { buildSandboxStatus, probeDocker } from "../../noxil/sandbox/status.js";
import { mutateConfigFileWithRetry } from "../../config/config.js";
import {
  applyFallbackChain,
  NoxilFallbackError,
  noxilAgentExists,
  parseFallbackChainParams,
  readFallbackChain,
} from "../../noxil/fallbacks/chain.js";
import { probeFallbackChainEntry } from "../../noxil/fallbacks/probe.js";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { GatewayRequestHandlers } from "./types.js";
import type { RespondFn } from "./response-types.js";

// Sync credentials live in the same key manager as provider keys, under reserved ids hidden from keys.list.
const SYNC_IDS = { session: "noxil-sync-session", passphrase: "noxil-sync-passphrase" } as const;
async function syncClient() {
  const km = await openKeyManager();
  const url = process.env.NOXIL_SERVER_URL?.trim();
  if (!km) return { error: "keys_unavailable" as const };
  if (!url) return { error: "server_not_configured" as const };
  const secrets: NoxilSyncSecrets = {
    get: (n) => km.resolve(SYNC_IDS[n]),
    set: (n, v) => km.save(SYNC_IDS[n], v),
    clear: (n) => km.remove(SYNC_IDS[n]),
  };
  return { client: createSyncClient({ baseUrl: url, secrets }) };
}
function syncFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilSyncError) {
    return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, `sync: ${e.code}`, { details: { code: e.code, ...(e.serverVersion !== undefined ? { version: e.serverVersion } : {}) } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "sync: failed"));
}
const COLLECTION = /^[a-z0-9][a-z0-9_-]{0,47}$/;
// Coding workspace: confined file operations inside an agent's workspace directory (see src/noxil/workspace/ops.ts).
type WsCtx = { respond: RespondFn; context: { getRuntimeConfig: () => never } };
async function withWorkspace(opts: { params: unknown; respond: WsCtx["respond"]; context: unknown }, fn: (root: string, p: Record<string, unknown>) => Promise<unknown>) {
  const p = ((opts.params ?? {}) as Record<string, unknown>);
  try {
    const cfg = (opts.context as unknown as WsCtx["context"]).getRuntimeConfig();
    const raw = typeof p.agentId === "string" && p.agentId ? p.agentId : resolveDefaultAgentId(cfg);
    const agentId = resolveConfiguredAgentIdOrRespondError(raw, cfg, opts.respond);
    if (!agentId) return;
    opts.respond(true, await fn(resolveAgentWorkspaceDir(cfg, agentId), p));
  } catch (e) {
    if (e instanceof ws.WorkspaceError) {
      return opts.respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `workspace: ${e.message}`, { details: { code: e.code, ...(e.detail ?? {}) } }));
    }
    return opts.respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "workspace: failed"));
  }
}
const sp = (p: Record<string, unknown>, k: string) => (typeof p[k] === "string" ? (p[k] as string) : "");


function str(params: unknown, key: string): string | undefined {
  const v = (params as Record<string, unknown> | null | undefined)?.[key];
  return typeof v === "string" ? v : undefined;
}

const keysUnavailable = () =>
  errorShape(ErrorCodes.UNAVAILABLE, "no secure key storage on this device (set NOXIL_KEYS_PASSPHRASE or install a keychain)");

export const noxilHandlers: GatewayRequestHandlers = {
  "noxil.license.status": async ({ respond }) => {
    respond(true, { ...toWire(await getEntitlement()), gating: isFeatureGatingEnabled() });
  },
  "noxil.license.activate": async ({ params, respond }) => {
    const token = str(params, "token");
    if (!token) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.license.activate params: token required"));
      return;
    }
    const r = await activateToken(token);
    if (!r.ok) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "license token rejected", { details: { code: r.error } }));
      return;
    }
    respond(true, toWire(r.entitlement));
  },
  "noxil.license.refresh": async ({ respond }) => {
    // Server round trip lands with the license server (docs/noxil-api.md section 4).
    respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "license server not configured"));
  },
  "noxil.license.portal": async ({ respond }) => {
    respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "billing portal not configured"));
  },
  "noxil.keys.list": async ({ respond }) => {
    const km = await openKeyManager();
    if (!km) return respond(false, undefined, keysUnavailable());
    respond(true, { backend: km.backendKind, keys: (await km.listMasked()).filter((k) => !k.provider.startsWith("noxil-sync-")) });
  },
  "noxil.keys.save": async ({ params, respond }) => {
    const provider = str(params, "provider");
    const secret = str(params, "secret");
    if (!provider || !validProviderId(provider) || provider.startsWith("noxil-sync-") || !secret?.trim()) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.keys.save params"));
      return;
    }
    const km = await openKeyManager();
    if (!km) return respond(false, undefined, keysUnavailable());
    await km.save(provider, secret);
    respond(true, { ok: true });
  },
  "noxil.keys.test": async ({ params, respond }) => {
    const provider = str(params, "provider");
    if (!provider || !validProviderId(provider)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.keys.test params"));
      return;
    }
    const km = await openKeyManager();
    if (!km) return respond(false, undefined, keysUnavailable());
    const key = await km.resolve(provider);
    if (!key) return respond(true, { ok: false, error: "no key saved for this provider" });
    respond(true, await probeProviderKey(provider, key));
  },
  "noxil.keys.remove": async ({ params, respond }) => {
    const provider = str(params, "provider");
    if (!provider || !validProviderId(provider)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.keys.remove params"));
      return;
    }
    const km = await openKeyManager();
    if (!km) return respond(false, undefined, keysUnavailable());
    await km.remove(provider);
    respond(true, { ok: true });
  },

  "noxil.templates.list": async ({ respond }) => {
    respond(true, { templates: NOXIL_TEMPLATES });
  },
  "noxil.templates.instantiate": async ({ params, respond }) => {
    const p = (params ?? {}) as { id?: unknown; vars?: unknown; tz?: unknown; cron?: unknown };
    try {
      const vars = p.vars && typeof p.vars === "object" ? (p.vars as Record<string, string>) : {};
      respond(true, { cronAdd: instantiateTemplate(String(p.id ?? ""), { vars, ...(typeof p.tz === "string" ? { tz: p.tz } : {}), ...(typeof p.cron === "string" ? { cron: p.cron } : {}) }) });
    } catch (e) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, (e as Error).message));
    }
  },
  "noxil.connectors.list": async ({ respond }) => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const exists = (kind: "skill" | "extension", source: string) =>
      fs.stat(path.join(root, kind === "skill" ? "skills" : "extensions", source)).then((st) => st.isDirectory(), () => false);
    respond(true, { connectors: await listConnectors(exists) });
  },
  "noxil.update.check": async ({ params, respond }) => {
    const url = process.env.NOXIL_SERVER_URL?.trim();
    if (!url) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "server not configured"));
    const channel = str(params, "channel") === "beta" ? "beta" : "stable";
    respond(true, await checkForNoxilUpdate({ baseUrl: url, currentVersion: process.env.NOXIL_VERSION ?? "0.0.0", channel, pinnedPublicKeyPem: process.env.NOXIL_RELEASE_PUBLIC_KEY_PEM }));
  },
  "noxil.sync.status": async ({ respond }) => {
    const c = await syncClient();
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { respond(true, await c.client.status()); } catch (e) { syncFail(respond, e); }
  },
  "noxil.sync.requestCode": async ({ params, respond }) => {
    const email = str(params, "email");
    const c = await syncClient();
    if (!email) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "email required"));
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { await c.client.requestCode(email); respond(true, { ok: true }); } catch (e) { syncFail(respond, e); }
  },
  "noxil.sync.verifyCode": async ({ params, respond }) => {
    const email = str(params, "email");
    const code = str(params, "code");
    const c = await syncClient();
    if (!email || !code) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "email and code required"));
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { await c.client.verifyCode(email, code); respond(true, { ok: true }); } catch (e) { syncFail(respond, e); }
  },
  "noxil.sync.setPassphrase": async ({ params, respond }) => {
    const passphrase = str(params, "passphrase");
    const c = await syncClient();
    if (!passphrase) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "passphrase required"));
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { await c.client.setPassphrase(passphrase); respond(true, { ok: true }); } catch (e) { syncFail(respond, e); }
  },
  "noxil.sync.signOut": async ({ respond }) => {
    const c = await syncClient();
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    await c.client.signOut();
    respond(true, { ok: true });
  },
  "noxil.sync.push": async ({ params, respond }) => {
    const p = (params ?? {}) as { collection?: unknown; data?: unknown; baseVersion?: unknown };
    const c = await syncClient();
    if (typeof p.collection !== "string" || !COLLECTION.test(p.collection) || !Number.isInteger(p.baseVersion) || (p.baseVersion as number) < 0) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.sync.push params"));
    }
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { respond(true, { version: await c.client.push(p.collection, p.data, p.baseVersion as number) }); } catch (e) { syncFail(respond, e); }
  },
  "noxil.sync.pull": async ({ params, respond }) => {
    const collection = str(params, "collection");
    const c = await syncClient();
    if (!collection || !COLLECTION.test(collection)) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid collection"));
    if (!c.client) return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, c.error));
    try { respond(true, (await c.client.pull(collection)) ?? { version: 0, data: null }); } catch (e) { syncFail(respond, e); }
  },

  "noxil.workspace.tree": (o) => withWorkspace(o, (root, p) => ws.listTree(root, sp(p, "path"), { depth: typeof p.depth === "number" ? p.depth : 1 })),
  "noxil.workspace.read": (o) => withWorkspace(o, (root, p) => ws.readText(root, sp(p, "path"))),
  "noxil.workspace.search": (o) => withWorkspace(o, (root, p) => ws.searchText(root, sp(p, "query"), { limit: typeof p.limit === "number" ? p.limit : 100 })),
  "noxil.workspace.write": (o) => withWorkspace(o, (root, p) => ws.writeText(root, sp(p, "path"), typeof p.content === "string" ? p.content : "", { ...(typeof p.expectedHash === "string" ? { expectedHash: p.expectedHash } : {}) })),
  "noxil.workspace.mkdir": (o) => withWorkspace(o, (root, p) => ws.makeDir(root, sp(p, "path"))),
  "noxil.workspace.rename": (o) => withWorkspace(o, (root, p) => ws.renamePath(root, sp(p, "from"), sp(p, "to"))),
  "noxil.workspace.delete": (o) => withWorkspace(o, (root, p) => ws.removePath(root, sp(p, "path"))),

  // Per-agent model fallback chain (src/noxil/fallbacks/). The upstream agents.update takes only a
  // model string or null; the object form {primary, fallbacks} is written here, server-side.
  "noxil.fallbacks.get": async ({ params, respond, context }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const rawAgentId = typeof p.agentId === "string" ? p.agentId.trim() : "";
    if (!rawAgentId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.fallbacks.get params: agentId required", { details: { code: "invalid_params" } }));
      return;
    }
    const cfg = (context as unknown as WsCtx["context"]).getRuntimeConfig();
    if (!noxilAgentExists(cfg, rawAgentId)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `agent "${rawAgentId}" not found`, { details: { code: "not_found" } }));
      return;
    }
    respond(true, { agentId: rawAgentId, ...readFallbackChain(cfg, rawAgentId) });
  },
  "noxil.fallbacks.set": async ({ params, respond, context }) => {
    let chain: ReturnType<typeof parseFallbackChainParams>;
    try {
      chain = parseFallbackChainParams(params);
    } catch (e) {
      if (e instanceof NoxilFallbackError) {
        respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, e.message, { details: { code: e.code } }));
        return;
      }
      throw e;
    }
    const cfg = (context as unknown as WsCtx["context"]).getRuntimeConfig();
    if (!noxilAgentExists(cfg, chain.agentId)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `agent "${chain.agentId}" not found`, { details: { code: "not_found" } }));
      return;
    }
    try {
      await mutateConfigFileWithRetry({
        mutate: (draft) => {
          applyFallbackChain(draft, chain.agentId, { primary: chain.primary, fallbacks: chain.fallbacks });
        },
      });
    } catch (e) {
      if (e instanceof NoxilFallbackError) {
        respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, e.message, { details: { code: e.code } }));
        return;
      }
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "fallbacks: config write failed"));
      return;
    }
    respond(true, { agentId: chain.agentId, primary: chain.primary, fallbacks: chain.fallbacks });
  },
  "noxil.fallbacks.test": async ({ params, respond, context }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const rawAgentId = typeof p.agentId === "string" ? p.agentId.trim() : "";
    if (!rawAgentId) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "invalid noxil.fallbacks.test params: agentId required", { details: { code: "invalid_params" } }));
      return;
    }
    const rawTimeout = typeof p.timeoutMs === "number" && Number.isFinite(p.timeoutMs) ? Math.floor(p.timeoutMs) : 20_000;
    const timeoutMs = Math.min(60_000, Math.max(5_000, rawTimeout));
    const cfg = (context as unknown as WsCtx["context"]).getRuntimeConfig();
    if (!noxilAgentExists(cfg, rawAgentId)) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `agent "${rawAgentId}" not found`, { details: { code: "not_found" } }));
      return;
    }
    const chain = readFallbackChain(cfg, rawAgentId);
    if (!chain.primary) {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "no fallback chain configured for this agent", { details: { code: "invalid_params" } }));
      return;
    }
    const results = [];
    for (const id of [chain.primary, ...chain.fallbacks]) {
      results.push(await probeFallbackChainEntry({ cfg, agentId: rawAgentId, id, timeoutMs }));
    }
    respond(true, { agentId: rawAgentId, results });
  },

  // Persistent memory: explicit per-user store (src/noxil/memory/). Scope = authenticated user, "local" on single-user gateways.
  "noxil.memory.remember": (o) => withMemory(o, (store, scope, p) => {
    const { record, created } = store.put(mem.parseDraft(scope, p));
    return { ...mem.toWire(record), created };
  }),
  "noxil.memory.recall": (o) => withMemory(o, (store, scope, p) => {
    const query = typeof p.query === "string" ? p.query.trim() : "";
    if (!query || query.length > mem.NOXIL_MEMORY_LIMITS.queryMax) throw new mem.NoxilMemoryError("invalid_params", "query is required");
    const maxChars = typeof p.maxChars === "number" && Number.isInteger(p.maxChars) && p.maxChars > 0 ? Math.min(p.maxChars, 8000) : undefined;
    return recallMemories(store, {
      scope, query,
      limit: mem.parseLimit(p.limit, mem.NOXIL_MEMORY_LIMITS.recallDefault, mem.NOXIL_MEMORY_LIMITS.recallMax),
      ...(mem.parseSince(p.since) !== undefined ? { since: mem.parseSince(p.since) } : {}),
      ...(mem.parseKinds(p.kinds) !== undefined ? { kinds: mem.parseKinds(p.kinds) } : {}),
      ...(maxChars !== undefined ? { maxChars } : {}),
    });
  }),
  "noxil.memory.get": (o) => withMemory(o, (store, scope, p) => {
    const rec = store.get(scope, mem.parseId(p));
    if (!rec) throw new mem.NoxilMemoryError("not_found", "memory not found");
    return mem.toWire(rec);
  }),
  "noxil.memory.update": (o) => withMemory(o, (store, scope, p) => {
    const rec = store.update(scope, mem.parseId(p), mem.parsePatch(p));
    if (!rec) throw new mem.NoxilMemoryError("not_found", "memory not found");
    return mem.toWire(rec);
  }),
  "noxil.memory.forget": (o) => withMemory(o, (store, scope, p) => ({ ok: store.remove(scope, mem.parseId(p)) })),
  "noxil.memory.list": (o) => withMemory(o, (store, scope, p) => {
    const offset = mem.parseOffset(p.cursor);
    const limit = mem.parseLimit(p.limit, mem.NOXIL_MEMORY_LIMITS.listDefault, mem.NOXIL_MEMORY_LIMITS.listMax);
    const { items, total } = store.list(scope, {
      ...(mem.parseKinds(p.kinds) !== undefined ? { kinds: mem.parseKinds(p.kinds) } : {}),
      ...(mem.parseSince(p.since) !== undefined ? { since: mem.parseSince(p.since) } : {}),
      limit, offset,
    });
    const next = offset + items.length;
    return { items: items.map(mem.toWire), total, ...(next < total ? { nextCursor: next } : {}) };
  }),
  "noxil.memory.stats": (o) => withMemory(o, (store, scope) => ({ backend: store.backend, scope, ...store.counts(scope) })),
  "noxil.memory.export": (o) => withMemory(o, (store, scope) => ({ records: store.exportAll(scope).map(mem.toWire) })),
  "noxil.memory.import": (o) => withMemory(o, (store, scope, p) => store.importAll(scope, mem.parseImportRecords(p.records))),

  // Provider registry + smart router (src/noxil/router/). BYOK: keyProvider references a noxil.keys id; secrets are never returned.
  "noxil.providers.list": async ({ respond }) => {
    respond(true, { providers: getNoxilProviderRegistry().list().map(providerWire) });
  },
  // Pick-from-catalog presets (46649445): ~30 popular providers + locals; the UI only collects a key.
  "noxil.providers.presets": async ({ respond }) => {
    respond(true, { presets: NOXIL_PROVIDER_PRESETS, custom: CUSTOM_PROVIDER_DRAFT });
  },
  "noxil.providers.addPreset": async ({ params, respond }) => {
    const presetId = str(params, "presetId");
    const preset = presetId ? getProviderPreset(presetId) : null;
    if (!preset) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "unknown presetId", { details: { code: "not_found" } }));
    try {
      const registry = getNoxilProviderRegistry();
      const models = Object.fromEntries(preset.capabilities.map((c) => [c, []]));
      const draft = {
        id: preset.id, label: preset.label, driver: preset.driver,
        ...(preset.baseUrl ? { baseUrl: preset.baseUrl } : {}),
        ...(preset.local ? {} : { keyProvider: preset.keyProvider }),
        models, costTier: preset.local ? 0 : 1, enabled: true,
      };
      const existing = registry.get(preset.id);
      respond(true, providerWire(existing ? registry.update(preset.id, draft) : registry.add(draft)));
    } catch (e) { registryFail(respond, e); }
  },
  // Live model list from the provider's API (frontend providers screen).
  "noxil.providers.listModels": async ({ params, respond }) => {
    const id = str(params, "id");
    const registry = getNoxilProviderRegistry();
    const provider = id ? registry.get(id) : null;
    if (!provider) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "provider not found", { details: { code: "not_found" } }));
    try {
      const apiKey = provider.keyProvider ? await resolveProviderKey(provider.keyProvider) : null;
      const models = await listModels(provider, apiKey);
      const caps = NOXIL_CAPABILITIES.filter((c) => (provider.models[c]?.length ?? 0) > 0);
      respond(true, { models, capabilities: caps, enabled: provider.models });
    } catch (e) { routerFail(respond, e); }
  },
  // Persist which of a provider's models are enabled per capability; the router only routes to enabled ones.
  "noxil.providers.setEnabledModels": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const id = typeof p.id === "string" ? p.id : "";
    const models = p.models as Record<string, unknown> | undefined;
    if (!id || typeof models !== "object" || models === null) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id and models (capability -> model id array) required"));
    }
    for (const [cap, list] of Object.entries(models)) {
      if (!NOXIL_CAPABILITIES.includes(cap as never)) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `unknown capability "${cap}"`));
      if (!Array.isArray(list) || list.some((m) => typeof m !== "string" || !m)) {
        return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `models.${cap} must be a non-empty-string array`));
      }
    }
    try {
      respond(true, providerWire(getNoxilProviderRegistry().update(id, { models })));
    } catch (e) { registryFail(respond, e); }
  },
  "noxil.providers.add": async ({ params, respond }) => {
    try {
      respond(true, providerWire(getNoxilProviderRegistry().add((params as Record<string, unknown> | null)?.record ?? params)));
    } catch (e) { registryFail(respond, e); }
  },
  "noxil.providers.update": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    try {
      if (typeof p.id !== "string") throw new NoxilRegistryError("invalid_params", "id required");
      respond(true, providerWire(getNoxilProviderRegistry().update(p.id, p.patch ?? {})));
    } catch (e) { registryFail(respond, e); }
  },
  "noxil.providers.remove": async ({ params, respond }) => {
    const id = str(params, "id");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id required"));
    respond(true, { ok: getNoxilProviderRegistry().remove(id) });
  },
  "noxil.providers.test": async ({ params, respond }) => {
    const id = str(params, "id");
    const registry = getNoxilProviderRegistry();
    const provider = id ? registry.get(id) : null;
    if (!provider) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "provider not found", { details: { code: "not_found" } }));
    const started = Date.now();
    try {
      const apiKey = provider.keyProvider ? await resolveProviderKey(provider.keyProvider) : null;
      const models = await listModels(provider, apiKey);
      respond(true, { ok: true, latencyMs: Date.now() - started, models: models.slice(0, 100) });
    } catch (e) {
      respond(true, { ok: false, latencyMs: Date.now() - started, error: (e as Error).message.slice(0, 300), ...(e instanceof NoxilDriverError ? { errorCode: e.code } : {}) });
    }
  },
  "noxil.providers.detect": async ({ respond }) => {
    respond(true, { found: await detectLocalProviders() });
  },
  "noxil.router.route": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const capability = parseCapability(p.capability);
    if (!capability) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `capability must be one of ${NOXIL_CAPABILITIES.join(", ")}`));
    respond(true, {
      candidates: routeCandidates(getNoxilProviderRegistry(), capability, {
        ...(typeof p.provider === "string" ? { provider: p.provider } : {}),
        ...(typeof p.maxCostTier === "number" ? { maxCostTier: p.maxCostTier } : {}),
      }),
    });
  },
  "noxil.router.complete": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    try {
      const messages = (p.messages ?? (typeof p.prompt === "string" ? [{ role: "user", content: p.prompt }] : [])) as NoxilChatMessage[];
      const routeOpts = {
        ...(typeof p.provider === "string" ? { provider: p.provider } : {}),
        ...(typeof p.maxCostTier === "number" ? { maxCostTier: p.maxCostTier } : {}),
      };
      const useCache = p.cache !== false;
      const scope = memoryScopeForClient(client);
      // Cache key covers the capability, the ordered candidate set and the request payload: a config
      // change (providers/models edited) changes the candidate list and therefore the key.
      const candidates = routeCandidates(getNoxilProviderRegistry(), "text", routeOpts);
      const key = useCache && candidates.length > 0
        ? cacheKey({ capability: "text", candidates: candidates.map((c) => `${c.providerId}:${c.model}`), request: { messages, maxTokens: p.maxTokens ?? null } })
        : null;
      if (key) {
        const hit = getNoxilCacheStore().get(scope, key);
        if (hit) {
          respond(true, { content: hit.content, model: hit.model, providerId: hit.providerId, ...(hit.usage ? { usage: hit.usage } : {}), cached: true, attempts: [] });
          return;
        }
      }
      const result = await completeWithFallback(routerDeps(), {
        messages,
        ...routeOpts,
        ...(typeof p.maxTokens === "number" ? { maxTokens: p.maxTokens } : {}),
      });
      if (key && typeof result.content === "string" && result.content) {
        getNoxilCacheStore().set(scope, { key, content: result.content, providerId: result.providerId, model: result.model, ...(result.usage ? { usage: result.usage } : {}) });
      }
      recordUsage(scope, result); // cache hits skip this: no provider call, no tokens spent
      respond(true, result);
    } catch (e) { routerFail(respond, e); }
  },
  // Response cache (src/noxil/cache/): prompt+model keyed, TTL + LRU, per user scope. Read-mostly introspection.
  "noxil.cache.stats": async ({ respond, client }) => {
    respond(true, getNoxilCacheStore().stats(memoryScopeForClient(client)));
  },
  "noxil.cache.clear": async ({ respond, client }) => {
    const removed = getNoxilCacheStore().clear(memoryScopeForClient(client));
    respond(true, { ok: true, removed });
  },
  // Evals (src/noxil/evals/): user-defined suites run through the live router. Runs cost real provider calls.
  // API-key service connectors (src/noxil/connectors/registry.ts). Tokens live in the key manager under
  // the connector's keyProvider id; these methods only verify + track connection state per scope.
  // Usage metering (src/noxil/usage/, 46632133): transparency counters on the customer's own provider accounts.
  // Local-model stack (46615669/46616652/46619622/46623683): hardware probe, bundled engines, model store.
  // QR pairing for the future Android app (46654343): short-lived single-use setup code,
  // payload shaped to drop straight into a QR. Codes live in memory only; device tokens persist hashed.
  "noxil.pairing.issueCode": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const address = (typeof p.address === "string" && p.address) || process.env.NOXIL_GATEWAY_PUBLIC_URL || "";
    try {
      const { code, expiresAt } = getNoxilPairingStore().issue(address, typeof p.ttlSeconds === "number" ? p.ttlSeconds : 300);
      respond(true, { code, expiresAt, qrPayload: pairingQrPayload(address, code, expiresAt) });
    } catch (e) {
      if (e instanceof NoxilPairingError) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `pairing: ${e.message}`, { details: { code: e.code } }));
      return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "pairing: failed"));
    }
  },
  "noxil.pairing.redeem": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const code = typeof p.code === "string" ? p.code : "";
    try {
      const r = getNoxilPairingStore().redeem(code, typeof p.label === "string" && p.label ? p.label : "android");
      respond(true, r);
    } catch (e) {
      if (e instanceof NoxilPairingError) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `pairing: ${e.message}`, { details: { code: e.code } }));
      return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "pairing: failed"));
    }
  },
  "noxil.pairing.listDevices": async ({ respond }) => {
    respond(true, { devices: getNoxilPairingStore().listDevices() });
  },
  "noxil.pairing.revokeDevice": async ({ params, respond }) => {
    const id = str(params, "id");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id required"));
    respond(true, { ok: getNoxilPairingStore().revokeDevice(id) });
  },
  // Chat channels (46578589/46636170: Telegram only). The desktop launcher reads this wiring and passes
  // TELEGRAM_BOT_TOKEN to the gateway process at spawn; the upstream channel plugin does the bot work.
  "noxil.channels.status": async ({ respond }) => {
    const wiring = getNoxilChannelsStore().get("telegram");
    const keySaved = wiring.keyProvider ? (await resolveProviderKey(wiring.keyProvider)) !== null : false;
    respond(true, { telegram: { ...wiring, keySaved } });
  },
  "noxil.channels.enable": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const keyProvider = (typeof p.keyProvider === "string" && p.keyProvider) || "telegram";
    if ((typeof p.channel === "string" ? p.channel : "telegram") !== "telegram") {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "only telegram is supported"));
    }
    const token = await resolveProviderKey(keyProvider);
    if (token === null) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `no bot token saved under "${keyProvider}" (noxil.keys.save first)`, { details: { code: "auth" } }));
    }
    // Verify the token before enabling so a bad token never wires the channel.
    const check = await verifyConnector(getApiConnector("telegram")!, token);
    if (!check.ok) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `telegram: ${check.detail}`, { details: { code: "auth" } }));
    }
    const wiring = getNoxilChannelsStore().enable("telegram", keyProvider);
    respond(true, { telegram: wiring, bot: check.detail, restartRequired: true });
  },
  "noxil.channels.disable": async ({ respond }) => {
    getNoxilChannelsStore().disable("telegram");
    respond(true, { ok: true, restartRequired: true });
  },
  // Sandbox screen state (read-only): Docker availability plus agents.defaults.sandbox config.
  "noxil.sandbox.status": async ({ respond, context }) => {
    const cfg = (context as unknown as WsCtx["context"]).getRuntimeConfig() as { agents?: { defaults?: { sandbox?: Record<string, unknown> } } };
    respond(true, buildSandboxStatus(cfg.agents?.defaults?.sandbox, await probeDocker()));
  },
  // Spending guard: payment-like computer.invoke actions are blocked until the user approves that exact action.
  "noxil.payments.pending": async ({ respond }) => {
    respond(true, { pending: getNoxilPaymentApprovals().pending().map(({ id, signal, sample, createdAt }) => ({ id, signal, sample, createdAt })) });
  },
  "noxil.payments.approve": async ({ params, respond }) => {
    const id = str(params, "id");
    const rec = id ? getNoxilPaymentApprovals().decide(id, "approved") : null;
    if (!rec) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "no pending payment approval with that id (it may have expired)", { details: { code: "not_found" } }));
    respond(true, { ok: true, id: rec.id, expiresInMs: 600_000 });
  },
  "noxil.payments.deny": async ({ params, respond }) => {
    const id = str(params, "id");
    const rec = id ? getNoxilPaymentApprovals().decide(id, "denied") : null;
    if (!rec) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "no pending payment approval with that id (it may have expired)", { details: { code: "not_found" } }));
    respond(true, { ok: true, id: rec.id });
  },
  // One-time notices (e.g. "We copied your old OpenClaw data."). Shown once; dismissed stays dismissed.
  "noxil.notices.list": async ({ respond }) => {
    respond(true, { notices: getNoxilNotices().list() });
  },
  "noxil.notices.dismiss": async ({ params, respond }) => {
    const id = str(params, "id");
    if (!id || !getNoxilNotices().dismiss(id)) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "no notice with that id", { details: { code: "not_found" } }));
    respond(true, { ok: true, id });
  },
  // ELITE AI (free): best-model routing over the user's own keys, with an on/off toggle and an editable priority list.
  "noxil.elite.get": async ({ respond }) => {
    const cfg = getNoxilEliteStore().get();
    const known = new Set(getNoxilProviderRegistry().list().map((p) => p.id));
    respond(true, { ...cfg, unknownProviders: cfg.priority.filter((id) => !known.has(id)) });
  },
  "noxil.elite.set": async ({ params, respond }) => {
    try {
      respond(true, getNoxilEliteStore().set(parseEliteConfig(params)));
    } catch (e) {
      if (e instanceof NoxilEliteError) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `invalid noxil.elite.set params: ${e.message}`, { details: { code: e.code } }));
      throw e;
    }
  },
  "noxil.hardware.probe": async ({ respond }) => {
    lastProbe = await probeHardware();
    respond(true, lastProbe);
  },
  "noxil.hardware.status": async ({ respond }) => {
    respond(true, lastProbe ?? await (async () => { lastProbe = await probeHardware(); return lastProbe; })());
  },
  "noxil.engines.status": async ({ respond }) => {
    respond(true, { llamacpp: { ...llamaServerStatus(), healthy: await llamaServerHealthy(), baseUrl: LLAMACPP_BASE_URL, defaults: NOXIL_LLAMACPP_DEFAULTS } });
  },
  "noxil.engines.start": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    try {
      let modelPath = typeof p.modelPath === "string" ? p.modelPath : "";
      let modelId = typeof p.modelId === "string" ? p.modelId : "";
      if (!modelPath && modelId) {
        const inst = getNoxilModelInstalls().get(modelId);
        if (!inst) throw new NoxilEngineError("not_found", `model "${modelId}" is not installed`);
        modelPath = inst.path;
      }
      if (!modelPath) throw new NoxilEngineError("invalid_params", "modelPath or modelId required");
      const settings = validateLlamaCppSettings(p.settings ?? {});
      const st = await startLlamaServer(modelPath, settings);
      // Register as a first-class router provider (46619622): same registry, costTier 0, routed identically.
      const reg = getNoxilProviderRegistry();
      const id = "llamacpp-local";
      const name = modelId || st.modelPath?.split("/").pop() || "local model";
      if (!reg.get(id)) {
        reg.add({ id, label: `Local: ${name}`, driver: "llamacpp", baseUrl: LLAMACPP_BASE_URL, models: { text: [name] }, costTier: 0, enabled: true });
      } else {
        reg.update(id, { label: `Local: ${name}`, models: { text: [name] }, enabled: true });
      }
      respond(true, { engine: st, providerId: id });
    } catch (e) { engineFail(respond, e); }
  },
  "noxil.engines.stop": async ({ respond }) => {
    const r = await stopLlamaServer();
    getNoxilProviderRegistry().update("llamacpp-local", { enabled: false });
    respond(true, r);
  },
  "noxil.models.catalog": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const cap = typeof p.capability === "string" ? p.capability : null;
    const hw = lastProbe;
    const entries = NOXIL_CURATED_MODELS
      .filter((e) => !cap || e.capability === cap)
      .map((e) => ({ ...e, fit: fitScore(e, hw), installed: getNoxilModelInstalls().get(e.id) !== null }))
      .sort((a, b) => b.fit.score - a.fit.score || a.sizeBytes - b.sizeBytes);
    respond(true, { models: entries, hardware: hw });
  },
  "noxil.models.search": async ({ params, respond }) => {
    const q = str(params, "query");
    if (!q) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "query required"));
    try {
      const token = await resolveProviderKey("huggingface");
      const hw = lastProbe;
      const results = (await hfSearchModels(q, token)).map((e) => ({ ...e, fit: fitScore(e, hw) }));
      respond(true, { models: results });
    } catch (e) { engineFail(respond, e); }
  },
  "noxil.models.install": async ({ params, respond }) => {
    const id = str(params, "id");
    const entry = NOXIL_CURATED_MODELS.find((e) => e.id === id);
    if (!entry) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "unknown curated model id", { details: { code: "not_found" } }));
    try {
      const installs = getNoxilModelInstalls();
      const existing = installs.get(id ?? "");
      if (existing) return respond(true, { install: existing, alreadyInstalled: true });
      const token = await resolveProviderKey("huggingface");
      const dest = installs.destPath(entry);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30 * 60_000); // multi-GB downloads
      try {
        const res = await fetch(hfResolveUrl(entry), {
          ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
          redirect: "follow",
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new NoxilEngineError("failed", `download HTTP ${res.status}`);
        const out = fsSync.createWriteStream(dest);
        for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
          out.write(chunk);
        }
        await new Promise<void>((resolve, reject) => { out.end(() => resolve()); out.on("error", reject); });
      } finally {
        clearTimeout(timer);
      }
      respond(true, { install: installs.add(entry, dest) });
    } catch (e) { engineFail(respond, e); }
  },
  "noxil.models.listInstalls": async ({ respond }) => {
    respond(true, { installs: getNoxilModelInstalls().list() });
  },
  "noxil.models.remove": async ({ params, respond }) => {
    const id = str(params, "id");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id required"));
    respond(true, { ok: getNoxilModelInstalls().remove(id) });
  },
  "noxil.usage.counters": async ({ respond, client }) => {
    const scope = memoryScopeForClient(client);
    respond(true, { counters: getNoxilUsageStore().counters(scope), totals: getNoxilUsageStore().totals(scope) });
  },
  "noxil.usage.estimate": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const providerId = typeof p.providerId === "string" ? p.providerId : "";
    const model = typeof p.model === "string" ? p.model : "";
    const inputTokens = typeof p.inputTokens === "number" && p.inputTokens >= 0 ? p.inputTokens : null;
    const outputTokens = typeof p.outputTokens === "number" && p.outputTokens >= 0 ? p.outputTokens : null;
    if (!providerId || !model || inputTokens === null || outputTokens === null) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "providerId, model, inputTokens, outputTokens required"));
    }
    const local = getNoxilProviderRegistry().get(providerId)?.costTier === 0;
    respond(true, getNoxilUsageStore().estimate(memoryScopeForClient(client), { providerId, model, inputTokens, outputTokens, ...(local ? { local: true } : {}) }));
  },
  "noxil.usage.prices": async ({ respond, client }) => {
    respond(true, getNoxilUsageStore().prices(memoryScopeForClient(client)));
  },
  "noxil.usage.setPrice": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const providerId = typeof p.providerId === "string" ? p.providerId : "";
    const modelPrefix = typeof p.modelPrefix === "string" ? p.modelPrefix : "";
    const inputPer1M = typeof p.inputPer1M === "number" && p.inputPer1M >= 0 ? p.inputPer1M : null;
    const outputPer1M = typeof p.outputPer1M === "number" && p.outputPer1M >= 0 ? p.outputPer1M : null;
    if (!providerId || !modelPrefix || inputPer1M === null || outputPer1M === null) {
      return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "providerId, modelPrefix, inputPer1M, outputPer1M required"));
    }
    getNoxilUsageStore().setPrice(memoryScopeForClient(client), { providerId, modelPrefix, inputPer1M, outputPer1M });
    respond(true, { ok: true });
  },
  "noxil.usage.reset": async ({ respond, client }) => {
    respond(true, { ok: true, removed: getNoxilUsageStore().reset(memoryScopeForClient(client)) });
  },
  "noxil.connectors.catalog": async ({ respond, client }) => {
    const scope = memoryScopeForClient(client);
    const states = getNoxilConnectorState().all(scope);
    respond(true, {
      connectors: NOXIL_API_CONNECTORS.map((c) => ({
        ...c,
        connection: states.find((s) => s.id === c.id) ?? null,
      })),
    });
  },
  "noxil.connectors.connect": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const id = typeof p.id === "string" ? p.id : "";
    const connector = getApiConnector(id);
    if (!connector) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "unknown connector", { details: { code: "not_found" } }));
    try {
      const token = await resolveProviderKey(connector.keyProvider);
      if (token === null) {
        throw new NoxilConnectorError("auth", `no key saved under "${connector.keyProvider}" - save the token first (noxil.keys.save)`);
      }
      const extra = (p.extra ?? undefined) as Record<string, string> | undefined;
      const result = await verifyConnector(connector, token, extra);
      const scope = memoryScopeForClient(client);
      if (result.ok) {
        const state = { id, status: "connected" as const, verifiedAt: new Date().toISOString(), detail: result.detail, ...(extra ? { extra } : {}) };
        getNoxilConnectorState().set(scope, state);
        respond(true, { connected: true, connection: state, experimental: connector.experimental === true });
      } else {
        getNoxilConnectorState().set(scope, { id, status: "error", verifiedAt: new Date().toISOString(), detail: result.detail });
        respond(true, { connected: false, error: result.detail });
      }
    } catch (e) { connectorFail(respond, e); }
  },
  "noxil.connectors.disconnect": async ({ params, respond, client }) => {
    const id = str(params, "id");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id required"));
    respond(true, { ok: getNoxilConnectorState().remove(memoryScopeForClient(client), id) });
  },
  "noxil.connectors.status": async ({ respond, client }) => {
    respond(true, { connections: getNoxilConnectorState().all(memoryScopeForClient(client)) });
  },
  "noxil.connectors.test": async ({ params, respond, client }) => {
    const id = str(params, "id");
    const connector = id ? getApiConnector(id) : null;
    if (!connector) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "unknown connector", { details: { code: "not_found" } }));
    try {
      const scope = memoryScopeForClient(client);
      const saved = getNoxilConnectorState().get(scope, id ?? "");
      const token = await resolveProviderKey(connector.keyProvider);
      if (token === null) throw new NoxilConnectorError("auth", `no key saved under "${connector.keyProvider}"`);
      const result = await verifyConnector(connector, token, saved?.extra);
      respond(true, result);
    } catch (e) { connectorFail(respond, e); }
  },
  // Bounded autonomy (src/noxil/autonomy/, user spec 46589398): standing tasks on cron with per-task
  // permission levels. Off-machine/account actions (act-external) NEVER run without a one-shot approval.
  "noxil.autonomy.addTask": async ({ params, respond, client }) => {
    try {
      const task = getNoxilAutonomyStore().addTask(memoryScopeForClient(client), params ?? {});
      respond(true, { task: { ...task, nextRunAt: new Date(nextCronFire(task.cron, Date.now()) ?? 0).toISOString() } });
    } catch (e) { autonomyFail(respond, e); }
  },
  "noxil.autonomy.listTasks": async ({ respond, client }) => {
    respond(true, { tasks: getNoxilAutonomyStore().listTasks(memoryScopeForClient(client)) });
  },
  "noxil.autonomy.updateTask": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const id = typeof p.id === "string" ? p.id : "";
    try {
      const task = getNoxilAutonomyStore().updateTask(memoryScopeForClient(client), id, {
        ...(typeof p.name === "string" ? { name: p.name } : {}),
        ...(typeof p.cron === "string" ? { cron: p.cron } : {}),
        ...(typeof p.prompt === "string" ? { prompt: p.prompt } : {}),
        ...(typeof p.level === "string" ? { level: p.level as never } : {}),
        ...(typeof p.enabled === "boolean" ? { enabled: p.enabled } : {}),
      });
      respond(true, { task });
    } catch (e) { autonomyFail(respond, e); }
  },
  "noxil.autonomy.removeTask": async ({ params, respond, client }) => {
    const id = str(params, "id");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "id required"));
    respond(true, { ok: getNoxilAutonomyStore().removeTask(memoryScopeForClient(client), id) });
  },
  // One run of a task through the router. act-external tasks require approvalId of an approved,
  // one-shot approval; it is consumed by the run and cannot be replayed.
  "noxil.autonomy.runNow": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const scope = memoryScopeForClient(client);
    const store = getNoxilAutonomyStore();
    const id = typeof p.id === "string" ? p.id : "";
    const task = id ? store.getTask(scope, id) : null;
    if (!task) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "task not found", { details: { code: "not_found" } }));
    try {
      if (task.level === "act-external") {
        const approvalId = typeof p.approvalId === "string" ? p.approvalId : "";
        if (!approvalId) {
          throw new NoxilAutonomyError("approval_required", "act-external task: pass approvalId of an approved approval (request one via noxil.autonomy.requestApproval)");
        }
        store.consumeApproval(scope, approvalId); // throws unless approved; one-shot
      }
      const result = await completeWithFallback(routerDeps(), { messages: [{ role: "user", content: task.prompt }] });
      const summary = result.content.slice(0, 500);
      store.markRun(scope, task.id, { ok: true, summary }, new Date(nextCronFire(task.cron, Date.now()) ?? 0).toISOString());
      store.audit(scope, { actor: "task", taskId: task.id, event: "task.ran", detail: `ok via ${result.providerId}/${result.model}` });
      respond(true, { ok: true, content: result.content, providerId: result.providerId, model: result.model });
    } catch (e) {
      if (e instanceof NoxilAutonomyError) return autonomyFail(respond, e);
      store.markRun(scope, task.id, { ok: false, summary: (e as Error).message.slice(0, 300) });
      store.audit(scope, { actor: "task", taskId: task.id, event: "task.failed", detail: (e as Error).message.slice(0, 300) });
      routerFail(respond, e);
    }
  },
  // Evaluate due tasks: read-only and act-local run; act-external tasks raise a pending approval instead of running.
  "noxil.autonomy.tick": async ({ respond, client }) => {
    const scope = memoryScopeForClient(client);
    const store = getNoxilAutonomyStore();
    const now = Date.now();
    const ran: string[] = [];
    const awaiting: string[] = [];
    for (const task of store.listTasks(scope)) {
      if (!task.enabled) continue;
      const after = task.lastRunAt ? Date.parse(task.lastRunAt) : Date.parse(task.createdAt) - 60_000;
      const due = nextCronFire(task.cron, after);
      if (due === null || due > now) continue;
      if (task.level === "act-external") {
        const pending = store.listApprovals(scope, "pending").some((a) => a.taskId === task.id);
        if (!pending) {
          store.requestApproval(scope, task.id, `run standing task "${task.name}"`, task.prompt.slice(0, 500));
          store.markRun(scope, task.id, { ok: false, summary: "awaiting approval" }, new Date(due).toISOString());
        }
        awaiting.push(task.name);
        continue;
      }
      try {
        const result = await completeWithFallback(routerDeps(), { messages: [{ role: "user", content: task.prompt }] });
        store.markRun(scope, task.id, { ok: true, summary: result.content.slice(0, 500) });
        store.audit(scope, { actor: "task", taskId: task.id, event: "task.ran", detail: `ok via ${result.providerId}/${result.model}` });
        ran.push(task.name);
      } catch (e) {
        store.markRun(scope, task.id, { ok: false, summary: (e as Error).message.slice(0, 300) });
        store.audit(scope, { actor: "task", taskId: task.id, event: "task.failed", detail: (e as Error).message.slice(0, 300) });
      }
    }
    respond(true, { ran, awaitingApproval: awaiting });
  },
  "noxil.autonomy.listApprovals": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const status = (p.status === "pending" || p.status === "approved" || p.status === "denied") ? p.status : undefined;
    respond(true, { approvals: getNoxilAutonomyStore().listApprovals(memoryScopeForClient(client), status) });
  },
  "noxil.autonomy.requestApproval": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const scope = memoryScopeForClient(client);
    const id = typeof p.taskId === "string" ? p.taskId : "";
    const task = id ? getNoxilAutonomyStore().getTask(scope, id) : null;
    if (!task) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "task not found", { details: { code: "not_found" } }));
    try {
      const approval = getNoxilAutonomyStore().requestApproval(scope, task.id,
        typeof p.action === "string" && p.action ? p.action : `run standing task "${task.name}"`,
        typeof p.detail === "string" ? p.detail : task.prompt.slice(0, 500));
      respond(true, { approval });
    } catch (e) { autonomyFail(respond, e); }
  },
  "noxil.autonomy.approve": async ({ params, respond, client }) => {
    const approvalId = str(params, "approvalId");
    try {
      respond(true, { approval: getNoxilAutonomyStore().resolveApproval(memoryScopeForClient(client), approvalId ?? "", "approved") });
    } catch (e) { autonomyFail(respond, e); }
  },
  "noxil.autonomy.deny": async ({ params, respond, client }) => {
    const approvalId = str(params, "approvalId");
    try {
      respond(true, { approval: getNoxilAutonomyStore().resolveApproval(memoryScopeForClient(client), approvalId ?? "", "denied") });
    } catch (e) { autonomyFail(respond, e); }
  },
  "noxil.autonomy.audit": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    respond(true, { events: getNoxilAutonomyStore().auditLog(memoryScopeForClient(client), typeof p.limit === "number" ? p.limit : 200) });
  },
  "noxil.evals.addSuite": async ({ params, respond, client }) => {
    try {
      const suite = getNoxilEvalStore().addSuite(memoryScopeForClient(client), params ?? {});
      respond(true, { suite });
    } catch (e) { evalFail(respond, e); }
  },
  "noxil.evals.listSuites": async ({ respond, client }) => {
    respond(true, { suites: getNoxilEvalStore().listSuites(memoryScopeForClient(client)) });
  },
  "noxil.evals.removeSuite": async ({ params, respond, client }) => {
    const id = str(params, "suiteId") || str(params, "name");
    if (!id) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "suiteId required"));
    respond(true, { ok: getNoxilEvalStore().removeSuite(memoryScopeForClient(client), id) });
  },
  "noxil.evals.run": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const store = getNoxilEvalStore();
    const scope = memoryScopeForClient(client);
    const id = typeof p.suiteId === "string" ? p.suiteId : (typeof p.name === "string" ? p.name : "");
    const suite = id ? store.getSuite(scope, id) : null;
    if (!suite) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "suite not found", { details: { code: "not_found" } }));
    const run = await runSuite(
      (req) => completeWithFallback(routerDeps(), req),
      suite,
      {
        ...(typeof p.provider === "string" ? { provider: p.provider } : {}),
        ...(typeof p.maxCostTier === "number" ? { maxCostTier: p.maxCostTier } : {}),
      },
    );
    store.recordRun(scope, run);
    respond(true, { run });
  },
  "noxil.evals.listRuns": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    respond(true, { runs: getNoxilEvalStore().listRuns(memoryScopeForClient(client), typeof p.suiteId === "string" ? p.suiteId : undefined) });
  },
  "noxil.evals.getRun": async ({ params, respond, client }) => {
    const runId = str(params, "runId");
    if (!runId) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "runId required"));
    const run = getNoxilEvalStore().getRun(memoryScopeForClient(client), runId);
    if (!run) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "run not found", { details: { code: "not_found" } }));
    respond(true, { run });
  },
  // RAG over the user's own files/text (src/noxil/rag/). Free path: local hashing embeddings (offline, zero cost).
  // BYOK path: an enabled provider with capability "embed" supplies embeddings (same key system as the router).
  "noxil.rag.addSource": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const scope = memoryScopeForClient(client);
    try {
      const title = typeof p.title === "string" ? p.title : "";
      let text = typeof p.text === "string" ? p.text : undefined;
      const filePath = typeof p.path === "string" ? p.path : undefined;
      if (text === undefined) {
        if (!filePath) throw new NoxilRagError("invalid_params", "text or path required");
        const stat = await fs.stat(filePath).catch(() => null);
        if (!stat?.isFile()) throw new NoxilRagError("not_found", "file not found");
        if (stat.size > 2_000_000) throw new NoxilRagError("too_large", "file exceeds 2 MB");
        text = await fs.readFile(filePath, "utf8");
      }
      const embed = await ragEmbedder();
      const source = await getNoxilRagStore().addSource(scope, {
        title,
        text,
        origin: filePath ? "file" : "text",
        ...(filePath ? { path: filePath } : {}),
      }, embed.fn);
      respond(true, { source });
    } catch (e) { ragFail(respond, e); }
  },
  "noxil.rag.listSources": async ({ respond, client }) => {
    respond(true, { sources: getNoxilRagStore().sources(memoryScopeForClient(client)) });
  },
  "noxil.rag.removeSource": async ({ params, respond, client }) => {
    const sourceId = str(params, "sourceId");
    if (!sourceId) return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "sourceId required"));
    respond(true, { ok: getNoxilRagStore().removeSource(memoryScopeForClient(client), sourceId) });
  },
  "noxil.rag.query": async ({ params, respond, client }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const scope = memoryScopeForClient(client);
    try {
      const store = getNoxilRagStore();
      const sourceId = typeof p.sourceId === "string" ? p.sourceId : undefined;
      const active = await ragActiveEmbedder(scope, sourceId);
      const hits = await store.query(scope, typeof p.query === "string" ? p.query : "", {
        ...(typeof p.limit === "number" ? { limit: p.limit } : {}),
        ...(sourceId ? { sourceId } : {}),
        embedder: active.embedder,
      }, active.queryEmbed);
      respond(true, {
        embedder: active.embedder,
        hits: hits.map((h) => ({
          sourceId: h.source.id, sourceTitle: h.source.title, origin: h.source.origin,
          ...(h.source.path ? { path: h.source.path } : {}),
          chunkId: h.chunk.id, index: h.chunk.index, text: h.chunk.text, start: h.chunk.start, end: h.chunk.end, score: h.score,
        })),
      });
    } catch (e) { ragFail(respond, e); }
  },
  "noxil.rag.stats": async ({ respond, client }) => {
    respond(true, getNoxilRagStore().stats(memoryScopeForClient(client)));
  },

  "noxil.router.generate": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    const capability = parseCapability(p.capability);
    if (!capability || capability === "text") return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "capability must be image, video or audio"));
    try {
      respond(true, await generateWithFallback(routerDeps(), {
        capability,
        prompt: typeof p.prompt === "string" ? p.prompt : "",
        ...(typeof p.provider === "string" ? { provider: p.provider } : {}),
        ...(typeof p.size === "string" ? { size: p.size } : {}),
      }));
    } catch (e) { routerFail(respond, e); }
  },
};

function parseCapability(v: unknown): NoxilCapability | null {
  return typeof v === "string" && (NOXIL_CAPABILITIES as readonly string[]).includes(v) ? (v as NoxilCapability) : null;
}

function providerWire(r: NoxilProviderRecord) {
  return {
    id: r.id, label: r.label, driver: r.driver,
    ...(r.baseUrl ? { baseUrl: r.baseUrl } : {}),
    ...(r.keyProvider ? { keyProvider: r.keyProvider } : {}),
    models: r.models, costTier: r.costTier, enabled: r.enabled,
    local: LOCAL_DRIVERS.includes(r.driver),
    createdAt: r.createdAt, updatedAt: r.updatedAt,
  };
}

function registryFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilRegistryError) {
    return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `providers: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "providers: registry unavailable"));
}

function routerFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilRouterError) {
    const code = e.code === "invalid_params" ? ErrorCodes.INVALID_REQUEST : ErrorCodes.UNAVAILABLE;
    return respond(false, undefined, errorShape(code, `router: ${e.message}`, { details: { code: e.code, ...(e.attempts ? { attempts: e.attempts } : {}) } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "router: failed"));
}

/** Record completion usage for metering (46632133). Local providers (costTier 0) count as free. */
function engineFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilEngineError) {
    const code = e.code === "not_available" || e.code === "failed" ? ErrorCodes.UNAVAILABLE : ErrorCodes.INVALID_REQUEST;
    return respond(false, undefined, errorShape(code, `engine: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "engine: failed"));
}

/** Last hardware probe, refreshed on demand by noxil.hardware.probe. */
let lastProbe: Awaited<ReturnType<typeof probeHardware>> | null = null;

function recordUsage(scope: string, result: { providerId: string; model: string; usage?: { promptTokens?: number; completionTokens?: number } }): void {
  const local = getNoxilProviderRegistry().get(result.providerId)?.costTier === 0;
  getNoxilUsageStore().record(scope, {
    providerId: result.providerId,
    model: result.model,
    ...(result.usage?.promptTokens !== undefined ? { inputTokens: result.usage.promptTokens } : {}),
    ...(result.usage?.completionTokens !== undefined ? { outputTokens: result.usage.completionTokens } : {}),
    ...(local ? { local: true } : {}),
  });
}

function autonomyFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilAutonomyError) {
    return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `autonomy: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "autonomy: failed"));
}

function connectorFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilConnectorError) {
    const code = e.code === "network" ? ErrorCodes.UNAVAILABLE : ErrorCodes.INVALID_REQUEST;
    return respond(false, undefined, errorShape(code, `connector: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "connector: failed"));
}

function evalFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilEvalError) {
    const code = e.code === "too_large" ? ErrorCodes.UNAVAILABLE : ErrorCodes.INVALID_REQUEST;
    return respond(false, undefined, errorShape(code, `evals: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "evals: failed"));
}

async function resolveProviderKey(keyProvider: string): Promise<string | null> {
  const km = await openKeyManager();
  if (!km) return null;
  return km.resolve(keyProvider);
}

function routerDeps() {
  const elite = getNoxilEliteStore().get();
  return {
    registry: getNoxilProviderRegistry(),
    resolveKey: resolveProviderKey,
    ...(elite.enabled ? { order: (c: ReturnType<typeof routeCandidates>) => eliteOrder(c, elite) } : {}),
  };
}

/** Embedding function for indexing: cheapest enabled provider with capability "embed", else the free local hasher. */
async function ragEmbedder(): Promise<{ fn: NoxilRagEmbedFn; embedder: string }> {
  const provider = routeCandidates(getNoxilProviderRegistry(), "embed")[0];
  if (!provider) return { fn: freeEmbedFn, embedder: "hash" };
  const rec = getNoxilProviderRegistry().get(provider.providerId);
  if (!rec) return { fn: freeEmbedFn, embedder: "hash" };
  const embedder = `${rec.id}:${provider.model}`;
  return {
    embedder,
    fn: async (texts) => {
      const apiKey = rec.keyProvider ? await resolveProviderKey(rec.keyProvider) : null;
      const vectors = await embedTexts(rec, apiKey, provider.model, texts);
      return { vectors, embedder };
    },
  };
}

/** Embedder active for a query: the one the target source (or the majority of the scope's sources) was indexed with. */
async function ragActiveEmbedder(scope: string, sourceId?: string): Promise<{ embedder: string; queryEmbed: (text: string) => Promise<number[]> }> {
  const store = getNoxilRagStore();
  const sources = store.sources(scope);
  const target = sourceId ? sources.find((s) => s.id === sourceId) : undefined;
  let embedder = target?.embedder;
  if (!embedder && sources.length > 0) {
    const counts = new Map<string, number>();
    for (const s of sources) counts.set(s.embedder, (counts.get(s.embedder) ?? 0) + 1);
    embedder = [...counts.entries()].toSorted((a, b) => b[1] - a[1])[0]![0];
  }
  if (!embedder || embedder === "hash") return { embedder: "hash", queryEmbed: freeQueryEmbed };
  const sep = embedder.indexOf(":"); // model ids may contain colons (ollama), provider ids may not
  const rec = sep > 0 ? getNoxilProviderRegistry().get(embedder.slice(0, sep)) : null;
  const model = sep > 0 ? embedder.slice(sep + 1) : "";
  if (!rec || !model) return { embedder: "hash", queryEmbed: freeQueryEmbed };
  return {
    embedder: `${rec.id}:${model}`,
    queryEmbed: async (text) => {
      const apiKey = rec.keyProvider ? await resolveProviderKey(rec.keyProvider) : null;
      const vectors = await embedTexts(rec, apiKey, model, [text]);
      return vectors[0]!;
    },
  };
}

function ragFail(respond: RespondFn, e: unknown) {
  if (e instanceof NoxilRagError) {
    return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `rag: ${e.message}`, { details: { code: e.code } }));
  }
  if (e instanceof NoxilDriverError) {
    return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, `rag: embedder failed: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "rag: failed"));
}

type MemoryCtx = { respond: RespondFn; client?: { authenticatedUserId?: string | null } | null };

/** Open the memory store, resolve the caller's scope, run fn, map errors to gateway error shapes. */
function withMemory(opts: { params: unknown; respond: MemoryCtx["respond"]; client?: MemoryCtx["client"] }, fn: (store: ReturnType<typeof getNoxilMemoryStore>, scope: string, p: Record<string, unknown>) => unknown): void {
  try {
    const store = getNoxilMemoryStore();
    const scope = memoryScopeForClient(opts.client);
    opts.respond(true, fn(store, scope, (opts.params ?? {}) as Record<string, unknown>));
  } catch (e) {
    if (e instanceof mem.NoxilMemoryError) {
      opts.respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `memory: ${e.message}`, { details: { code: e.code } }));
      return;
    }
    opts.respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "memory: store unavailable"));
  }
}
