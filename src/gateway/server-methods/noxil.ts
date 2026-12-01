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
import { detectLocalProviders, listModels, NoxilDriverError, type NoxilChatMessage } from "../../noxil/router/drivers.js";
import fs from "node:fs/promises";
import path from "node:path";
import type { GatewayRequestHandlers } from "./types.js";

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
function syncFail(respond: (ok: boolean, p?: unknown, e?: unknown) => void, e: unknown) {
  if (e instanceof NoxilSyncError) {
    return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, `sync: ${e.code}`, { details: { code: e.code, ...(e.serverVersion !== undefined ? { version: e.serverVersion } : {}) } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "sync: failed"));
}
const COLLECTION = /^[a-z0-9][a-z0-9_-]{0,47}$/;
// Coding workspace: confined file operations inside an agent's workspace directory (see src/noxil/workspace/ops.ts).
type WsCtx = { respond: (ok: boolean, p?: unknown, e?: unknown) => void; context: { getRuntimeConfig: () => never } };
async function withWorkspace(opts: { params: unknown; respond: WsCtx["respond"]; context: unknown }, fn: (root: string, p: Record<string, unknown>) => Promise<unknown>) {
  const p = ((opts.params ?? {}) as Record<string, unknown>);
  try {
    const cfg = (opts.context as WsCtx["context"]).getRuntimeConfig();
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
  "noxil.router.complete": async ({ params, respond }) => {
    const p = (params ?? {}) as Record<string, unknown>;
    try {
      const result = await completeWithFallback(routerDeps(), {
        messages: (p.messages ?? (typeof p.prompt === "string" ? [{ role: "user", content: p.prompt }] : [])) as NoxilChatMessage[],
        ...(typeof p.provider === "string" ? { provider: p.provider } : {}),
        ...(typeof p.maxCostTier === "number" ? { maxCostTier: p.maxCostTier } : {}),
        ...(typeof p.maxTokens === "number" ? { maxTokens: p.maxTokens } : {}),
      });
      respond(true, result);
    } catch (e) { routerFail(respond, e); }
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

function registryFail(respond: (ok: boolean, p?: unknown, e?: unknown) => void, e: unknown) {
  if (e instanceof NoxilRegistryError) {
    return respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, `providers: ${e.message}`, { details: { code: e.code } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "providers: registry unavailable"));
}

function routerFail(respond: (ok: boolean, p?: unknown, e?: unknown) => void, e: unknown) {
  if (e instanceof NoxilRouterError) {
    const code = e.code === "invalid_params" ? ErrorCodes.INVALID_REQUEST : ErrorCodes.UNAVAILABLE;
    return respond(false, undefined, errorShape(code, `router: ${e.message}`, { details: { code: e.code, ...(e.attempts ? { attempts: e.attempts } : {}) } }));
  }
  return respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "router: failed"));
}

async function resolveProviderKey(keyProvider: string): Promise<string | null> {
  const km = await openKeyManager();
  if (!km) return null;
  return km.resolve(keyProvider);
}

function routerDeps() {
  return { registry: getNoxilProviderRegistry(), resolveKey: resolveProviderKey };
}

type MemoryCtx = { respond: (ok: boolean, p?: unknown, e?: unknown) => void; client?: { authenticatedUserId?: string | null } | null };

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
