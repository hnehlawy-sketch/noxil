/**
 * Noxil gateway API contract (ui mirror of docs/noxil-api.md, v0.1 draft).
 * Types only: the UI never reads keys or tokens directly, it calls gateway
 * methods in the `noxil.*` namespace through the gateway client.
 *
 * Gating: a single switch, env NOXIL_FEATURE_GATING on the backend, decides
 * whether locks exist at all. The UI learns it from `noxil.license.status`
 * (`gating: false` = everything unlocked, plan "open", no locks, no plan
 * names, no upgrade prompts anywhere in the UI).
 */

export const NOXIL_FEATURE_IDS = [
  "always-on-agent",
  "scheduled-tasks",
  "encrypted-sync",
  "browser-agents",
  "workflow-builder",
  "multi-agent-teams",
  "voice-packs",
  "research-suite",
  "connector-pack",
  "priority-updates",
] as const;

export type NoxilFeatureId = (typeof NOXIL_FEATURE_IDS)[number];

export type NoxilPlan = "open" | "free" | "pro";
export type NoxilEntitlementStatus = "none" | "active" | "grace" | "expired";

export type NoxilEntitlement = {
  plan: NoxilPlan;
  status: NoxilEntitlementStatus;
  /** false = everything unlocked; UI must not show locks, plan names or upsell. */
  gating: boolean;
  features: string[];
  /** epoch seconds (end of period, or end of offline grace) */
  validUntil?: number;
};

export type NoxilKeyInfo = {
  provider: string;
  /** masked, e.g. `sk-...cdef`. Full keys are never returned. */
  hint: string;
};

export type NoxilLicenseActivateErrorCode =
  | "malformed"
  | "unknown-key"
  | "bad-signature"
  | "bad-payload"
  | "device-mismatch";

/** Feature gate error: `{code:"FORBIDDEN", details:{code:"feature_locked", feature}}`. */
export type NoxilFeatureLockedDetails = {
  code: "feature_locked";
  feature: string;
};

/** Reads the gateway-client error shape without importing its classes. */
export function readFeatureLocked(error: unknown): NoxilFeatureLockedDetails | null {
  if (typeof error !== "object" || error === null) {
    return null;
  }
  const details = (error as { details?: unknown }).details;
  if (typeof details !== "object" || details === null) {
    return null;
  }
  const record = details as { code?: unknown; feature?: unknown };
  if (record.code === "feature_locked" && typeof record.feature === "string") {
    return { code: "feature_locked", feature: record.feature };
  }
  return null;
}

// ---- Sync (passwordless email code + end-to-end encrypted collections) ----

export type NoxilSyncCollectionInfo = {
  name: string;
  version: number;
  updatedAt: number;
};

export type NoxilSyncStatus =
  | { signedIn: false; hasPassphrase: boolean }
  | { signedIn: true; hasPassphrase: boolean; collections?: NoxilSyncCollectionInfo[] };

export type NoxilSyncPullResult = { version: number; data: unknown };
export const NOXIL_SYNC_VERSION_CONFLICT = "version_conflict";
export const NOXIL_SYNC_WRONG_PASSPHRASE = "wrong_passphrase_or_tampered";

// ---- Workflow templates ----

export type NoxilTemplateVar = { key: string; label: string; default?: string };
export type NoxilTemplate = {
  id: string;
  title: string;
  description: string;
  category: string;
  cron: string;
  vars: NoxilTemplateVar[];
  prompt: string;
};

// ---- Connectors ----

export type NoxilConnectorDetected = "ready" | "needs-setup" | "unknown";
export type NoxilConnector = {
  id: string;
  title: string;
  services: string[];
  kind: string;
  source: string;
  bin?: string;
  setup: string;
  detected: NoxilConnectorDetected;
};

// ---- Updates ----

export type NoxilUpdateCheckResult =
  | { status: "up-to-date" }
  | { status: "available"; version: string; url: string; sha256: string; notes?: string }
  | { status: "unverified"; reason: string };

export type NoxilUpdateChannel = "stable" | "beta";

/** The gateway surface the UI binds to. Implemented by the live gateway
 * client and by the mock in ./mock.ts (dev, e2e and design work). */
export type NoxilApi = {
  licenseStatus(): Promise<NoxilEntitlement>;
  licenseActivate(token: string): Promise<NoxilEntitlement>;
  licenseRefresh(): Promise<NoxilEntitlement>;
  licensePortal(): Promise<{ url: string }>;

  keysList(): Promise<NoxilKeyInfo[]>;
  keysSave(provider: string, secret: string): Promise<{ ok: true }>;
  keysTest(provider: string): Promise<{ ok: boolean; error?: string }>;
  keysRemove(provider: string): Promise<{ ok: true }>;

  syncStatus(): Promise<NoxilSyncStatus>;
  syncRequestCode(email: string): Promise<{ ok: true }>;
  syncVerifyCode(email: string, code: string): Promise<{ ok: true }>;
  syncSetPassphrase(passphrase: string): Promise<{ ok: true }>;
  syncSignOut(): Promise<{ ok: true }>;
  syncPush(collection: string, data: unknown, baseVersion: number): Promise<{ version: number }>;
  syncPull(collection: string): Promise<NoxilSyncPullResult>;

  templatesList(): Promise<{ templates: NoxilTemplate[] }>;
  templatesInstantiate(
    id: string,
    opts?: { vars?: Record<string, string>; tz?: string; cron?: string },
  ): Promise<{ cronAdd: Record<string, unknown> }>;

  connectorsList(): Promise<{ connectors: NoxilConnector[] }>;

  updateCheck(channel?: NoxilUpdateChannel): Promise<NoxilUpdateCheckResult>;
};

/** Provider id rule from the contract (`noxil.keys.save`). */
export const NOXIL_PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Reserved key-manager ids for sync credentials; the UI must never offer
 * them as provider ids and `keys.list` never returns them. */
export const NOXIL_SYNC_KEY_PREFIX = "noxil-sync-";
