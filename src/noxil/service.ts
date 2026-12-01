import { randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveStateDir } from "../config/state-dir.js";
import { featureForMethod, isFeatureGatingEnabled } from "./gate.js";
import { NOXIL_PRO_FEATURES, type NoxilProFeature } from "./license/features.js";
import {
  NOXIL_FREE_ENTITLEMENT,
  hasNoxilFeature,
  resolveNoxilEntitlement,
  verifyNoxilToken,
  type NoxilEntitlement,
  type NoxilPublicKeys,
  type NoxilTokenError,
} from "./license/token.js";
import {
  createLibsecretBackend,
  createWindowsDpapiBackend,
  createMacosKeychainBackend,
  createNoxilKeyManager,
  createPassphraseBackend,
  type NoxilKeyManager,
} from "./keys/keystore.js";

const execFileAsync = promisify(execFile);

export type NoxilEntitlementWire = {
  plan: string;
  status: string;
  features: string[];
  validUntil?: number;
};

export function toWire(ent: NoxilEntitlement): NoxilEntitlementWire {
  return {
    plan: ent.plan,
    status: ent.status,
    features: [...ent.features].toSorted(),
    ...(ent.validUntil !== undefined ? { validUntil: ent.validUntil } : {}),
  };
}

function noxilDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveStateDir(env), "noxil");
}

/** Public keys that verify license tokens. Override with NOXIL_LICENSE_PUBLIC_KEYS (JSON kid -> PEM). */
export function loadLicensePublicKeys(env: NodeJS.ProcessEnv = process.env): NoxilPublicKeys {
  const raw = env.NOXIL_LICENSE_PUBLIC_KEYS?.trim();
  if (!raw) return BUILTIN_PUBLIC_KEYS;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return typeof parsed === "object" && parsed ? (parsed as NoxilPublicKeys) : BUILTIN_PUBLIC_KEYS;
  } catch {
    return BUILTIN_PUBLIC_KEYS;
  }
}
/** Empty until the license server key pair exists. Activation fails closed with "unknown-key". */
const BUILTIN_PUBLIC_KEYS: NoxilPublicKeys = {};

export type LicenseFileState = { token: string; lastSeenSec: number };

export async function readLicenseState(dir = noxilDir()): Promise<LicenseFileState | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, "license.json"), "utf8")) as LicenseFileState;
  } catch {
    return null;
  }
}
export async function writeLicenseState(state: LicenseFileState, dir = noxilDir()): Promise<void> {
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(dir, "license.json"), JSON.stringify(state), { mode: 0o600 });
}

/** Random per-install id (not hardware based). Tokens minted for a deviceId only verify on this install. */
export async function getDeviceId(dir = noxilDir()): Promise<string> {
  const file = path.join(dir, "device-id");
  try {
    const existing = (await fs.readFile(file, "utf8")).trim();
    if (/^[a-f0-9]{32}$/.test(existing)) return existing;
  } catch {
    // create below
  }
  const id = randomBytes(16).toString("hex");
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await fs.writeFile(file, id, { mode: 0o600 });
  return id;
}

/** What the UI sees when gating is off: everything unlocked, no plan concept. */
export function openEntitlement(): NoxilEntitlement {
  return { plan: "open", status: "active", features: new Set(NOXIL_PRO_FEATURES) };
}

export async function getEntitlement(opts: {
  nowSec?: number;
  dir?: string;
  keys?: NoxilPublicKeys;
  deviceId?: string;
  env?: NodeJS.ProcessEnv;
} = {}): Promise<NoxilEntitlement> {
  if (!isFeatureGatingEnabled(opts.env ?? process.env)) return openEntitlement();
  const dir = opts.dir ?? noxilDir();
  const state = await readLicenseState(dir);
  if (!state) return NOXIL_FREE_ENTITLEMENT;
  const verified = verifyNoxilToken(state.token, opts.keys ?? loadLicensePublicKeys(), {
    deviceId: opts.deviceId ?? (await getDeviceId(dir)),
  });
  if (!verified.ok) return NOXIL_FREE_ENTITLEMENT;
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const ent = resolveNoxilEntitlement(verified.payload, now, state.lastSeenSec);
  if (now > state.lastSeenSec) {
    await writeLicenseState({ token: state.token, lastSeenSec: now }, dir).catch(() => undefined);
  }
  return ent;
}

export async function activateToken(
  token: string,
  opts: { nowSec?: number; dir?: string; keys?: NoxilPublicKeys; deviceId?: string } = {},
): Promise<{ ok: true; entitlement: NoxilEntitlement } | { ok: false; error: NoxilTokenError }> {
  const dir = opts.dir ?? noxilDir();
  const verified = verifyNoxilToken(token, opts.keys ?? loadLicensePublicKeys(), {
    deviceId: opts.deviceId ?? (await getDeviceId(dir)),
  });
  if (!verified.ok) return verified;
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const prev = await readLicenseState(dir);
  await writeLicenseState({ token: token.trim(), lastSeenSec: Math.max(now, prev?.lastSeenSec ?? 0) }, dir);
  return { ok: true, entitlement: await getEntitlement({ ...opts, dir }) };
}

/** Throws a feature_locked error shape payload source; callers map it to a gateway error. */
export async function assertFeature(feature: NoxilProFeature): Promise<boolean> {
  return hasNoxilFeature(await getEntitlement(), feature);
}

export function listProFeatureIds(): readonly string[] {
  return NOXIL_PRO_FEATURES;
}

// ---- keys ----
export async function openKeyManager(env: NodeJS.ProcessEnv = process.env): Promise<NoxilKeyManager | null> {
  const dir = noxilDir(env);
  const indexFile = path.join(dir, "keys-index.json");
  const index = {
    async read() {
      try { return JSON.parse(await fs.readFile(indexFile, "utf8")) as string[]; } catch { return []; }
    },
    async write(ids: string[]) {
      await fs.mkdir(dir, { recursive: true, mode: 0o700 });
      await fs.writeFile(indexFile, JSON.stringify(ids), { mode: 0o600 });
    },
  };
  if (os.platform() === "darwin") return createNoxilKeyManager(createMacosKeychainBackend(index));
  if (os.platform() === "linux") {
    const has = await execFileAsync("secret-tool", ["--version"]).then(() => true, () => false);
    if (has) return createNoxilKeyManager(createLibsecretBackend(index));
  }
  if (os.platform() === "win32") {
    const kdir = path.join(dir, "keys-dpapi");
    return createNoxilKeyManager(
      createWindowsDpapiBackend({
        async read(p) { try { return await fs.readFile(path.join(kdir, `${p}.b64`), "utf8"); } catch { return null; } },
        async write(p, b64) { await fs.mkdir(kdir, { recursive: true, mode: 0o700 }); await fs.writeFile(path.join(kdir, `${p}.b64`), b64, { mode: 0o600 }); },
        async remove(p) { await fs.rm(path.join(kdir, `${p}.b64`), { force: true }); },
        async list() { try { return (await fs.readdir(kdir)).filter((f) => f.endsWith(".b64")).map((f) => f.slice(0, -4)).toSorted(); } catch { return []; } },
      }),
    );
  }
  const pass = env.NOXIL_KEYS_PASSPHRASE;
  if (pass) {
    const file = path.join(dir, "keys.enc.json");
    return createNoxilKeyManager(
      createPassphraseBackend(
        {
          async read() { try { return await fs.readFile(file, "utf8"); } catch { return null; } },
          async write(b) { await fs.mkdir(dir, { recursive: true, mode: 0o700 }); await fs.writeFile(file, b, { mode: 0o600 }); },
        },
        pass,
      ),
    );
  }
  return null;
}

const PROVIDER_PROBES: Record<string, (key: string) => { url: string; headers: Record<string, string> }> = {
  openai: (k) => ({ url: "https://api.openai.com/v1/models", headers: { authorization: `Bearer ${k}` } }),
  anthropic: (k) => ({ url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": k, "anthropic-version": "2023-06-01" } }),
  google: (k) => ({ url: "https://generativelanguage.googleapis.com/v1beta/models", headers: { "x-goog-api-key": k } }),
};

export async function probeProviderKey(provider: string, key: string, fetchFn: typeof fetch = fetch): Promise<{ ok: boolean; error?: string }> {
  const probe = PROVIDER_PROBES[provider];
  if (!probe) return { ok: false, error: "no test available for this provider" };
  const { url, headers } = probe(key);
  try {
    const res = await fetchFn(url, { headers, signal: AbortSignal.timeout(10_000) });
    return res.ok ? { ok: true } : { ok: false, error: `provider answered HTTP ${res.status}` };
  } catch {
    return { ok: false, error: "could not reach provider" };
  }
}

/** Returns a gateway error payload when `method` is locked for the current entitlement, else null. */
export async function noxilFeatureGateError(
  method: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ code: "FORBIDDEN"; message: string; details: { code: "feature_locked"; feature: string } } | null> {
  if (!isFeatureGatingEnabled(env)) return null;
  const feature = featureForMethod(method);
  if (!feature) return null;
  if (await assertFeature(feature)) return null;
  return {
    code: "FORBIDDEN",
    message: `feature locked: ${feature} requires Noxil Pro`,
    details: { code: "feature_locked", feature },
  };
}
