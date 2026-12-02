import fs from "node:fs";
import path from "node:path";

/**
 * Noxil provider registry: user-registered AI providers (bring your own keys),
 * classified by capability. Persisted as JSON under <stateDir>/noxil/providers.json.
 * Secrets never live here: `keyProvider` references an id in the device key manager
 * (src/noxil/keys/keystore.ts), same ids as noxil.keys.*.
 */

export const NOXIL_CAPABILITIES = ["text", "image", "video", "audio", "embed"] as const;
export type NoxilCapability = (typeof NOXIL_CAPABILITIES)[number];

export const NOXIL_PROVIDER_DRIVERS = [
  "openai-compatible", // OpenAI, OpenRouter, Groq, Together, any /v1/chat/completions endpoint
  "anthropic",
  "gemini",
  "ollama", // local, http://127.0.0.1:11434
  "lmstudio", // local, http://127.0.0.1:1234
  "llamacpp", // local, http://127.0.0.1:8080
  "higgsfield", // hosted image/video generation, https://api.higgsfield.ai
] as const;
export type NoxilProviderDriver = (typeof NOXIL_PROVIDER_DRIVERS)[number];

export const LOCAL_DRIVERS: readonly NoxilProviderDriver[] = ["ollama", "lmstudio", "llamacpp"];

export type NoxilProviderRecord = {
  id: string;
  label: string;
  driver: NoxilProviderDriver;
  /** Endpoint base URL. Fixed default per local driver; required for openai-compatible; unused for anthropic/gemini unless a proxy is used. */
  baseUrl?: string;
  /** Key id in the device key manager. Optional for local drivers. */
  keyProvider?: string;
  /** capability -> model ids the user enabled for it. */
  models: Partial<Record<NoxilCapability, string[]>>;
  /** Lower = preferred by the router. 0 = local/free. */
  costTier: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
};

export class NoxilRegistryError extends Error {
  readonly code: "invalid_params" | "not_found" | "conflict";
  constructor(code: NoxilRegistryError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export function validProviderId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id);
}

export function defaultBaseUrl(driver: NoxilProviderDriver): string | undefined {
  switch (driver) {
    case "ollama": return "http://127.0.0.1:11434";
    case "lmstudio": return "http://127.0.0.1:1234";
    case "llamacpp": return "http://127.0.0.1:8080";
    case "openai-compatible": return undefined; // user must supply
    case "anthropic": return "https://api.anthropic.com";
    case "gemini": return "https://generativelanguage.googleapis.com";
    default: return undefined;
  }
}

export function validateProviderDraft(raw: unknown, existing?: NoxilProviderRecord): NoxilProviderRecord {
  const p = (raw ?? {}) as Record<string, unknown>;
  const now = Date.now();
  const id = existing?.id ?? (typeof p.id === "string" ? p.id.trim() : "");
  if (!validProviderId(id)) throw new NoxilRegistryError("invalid_params", "id must match ^[a-z0-9][a-z0-9._-]{0,63}$");
  const driver = (p.driver ?? existing?.driver) as NoxilProviderDriver;
  if (!(NOXIL_PROVIDER_DRIVERS as readonly string[]).includes(driver)) {
    throw new NoxilRegistryError("invalid_params", `driver must be one of ${NOXIL_PROVIDER_DRIVERS.join(", ")}`);
  }
  const baseUrl = (typeof p.baseUrl === "string" && p.baseUrl.trim() ? p.baseUrl.trim().replace(/\/+$/, "") : existing?.baseUrl) ?? defaultBaseUrl(driver);
  if (driver === "openai-compatible" && !baseUrl) throw new NoxilRegistryError("invalid_params", "baseUrl is required for openai-compatible");
  if (baseUrl !== undefined && !/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?/.test(baseUrl)) {
    throw new NoxilRegistryError("invalid_params", "baseUrl must be https, or http only on localhost");
  }
  const keyProvider = typeof p.keyProvider === "string" && p.keyProvider.trim() ? p.keyProvider.trim() : existing?.keyProvider;
  if (keyProvider !== undefined && !validProviderId(keyProvider)) throw new NoxilRegistryError("invalid_params", "keyProvider must be a key-manager id");
  if (!LOCAL_DRIVERS.includes(driver) && !keyProvider && !existing) throw new NoxilRegistryError("invalid_params", "keyProvider is required for non-local providers (save the key first with noxil.keys.save)");
  const rawModels = (p.models ?? existing?.models ?? {}) as Record<string, unknown>;
  const models: Partial<Record<NoxilCapability, string[]>> = {};
  for (const cap of NOXIL_CAPABILITIES) {
    const list = rawModels[cap];
    if (list === undefined) continue;
    if (!Array.isArray(list) || list.some((m) => typeof m !== "string" || !m.trim())) {
      throw new NoxilRegistryError("invalid_params", `models.${cap} must be an array of model id strings`);
    }
    models[cap] = (list as string[]).map((m) => m.trim());
  }
  if (Object.values(models).every((l) => !l || l.length === 0)) {
    throw new NoxilRegistryError("invalid_params", "at least one capability model is required");
  }
  const costTier = typeof p.costTier === "number" && Number.isFinite(p.costTier) && p.costTier >= 0 ? p.costTier : (existing?.costTier ?? (LOCAL_DRIVERS.includes(driver) ? 0 : 1));
  const label = (typeof p.label === "string" && p.label.trim() ? p.label.trim() : existing?.label) ?? id;
  return {
    id, label, driver, ...(baseUrl ? { baseUrl } : {}), ...(keyProvider ? { keyProvider } : {}),
    models, costTier,
    enabled: typeof p.enabled === "boolean" ? p.enabled : (existing?.enabled ?? true),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export type NoxilProviderRegistry = {
  list(): NoxilProviderRecord[];
  get(id: string): NoxilProviderRecord | null;
  add(draft: unknown): NoxilProviderRecord;
  update(id: string, patch: unknown): NoxilProviderRecord;
  remove(id: string): boolean;
};

export function openProviderRegistry(dir: string): NoxilProviderRegistry {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "providers.json");
  let rows: NoxilProviderRecord[] = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as NoxilProviderRecord[];
      if (Array.isArray(parsed)) rows = parsed;
    } catch { rows = []; }
  }
  function persist(): void {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rows, null, 1));
    fs.renameSync(tmp, file);
  }
  return {
    list: () => rows.map((r) => ({ ...r })),
    get: (id) => {
      const r = rows.find((x) => x.id === id);
      return r ? { ...r } : null;
    },
    add(draft) {
      const rec = validateProviderDraft(draft);
      if (rows.some((x) => x.id === rec.id)) throw new NoxilRegistryError("conflict", `provider "${rec.id}" already exists`);
      rows.push(rec);
      persist();
      return { ...rec };
    },
    update(id, patch) {
      const cur = rows.find((x) => x.id === id);
      if (!cur) throw new NoxilRegistryError("not_found", `provider "${id}" not found`);
      const rec = validateProviderDraft({ ...(patch as Record<string, unknown>), id }, cur);
      rows = rows.map((x) => (x.id === id ? rec : x));
      persist();
      return { ...rec };
    },
    remove(id) {
      const n = rows.length;
      rows = rows.filter((x) => x.id !== id);
      if (rows.length !== n) persist();
      return rows.length !== n;
    },
  };
}
