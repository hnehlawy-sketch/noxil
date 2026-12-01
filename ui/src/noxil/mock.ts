/**
 * In-memory mock of the Noxil gateway API (NoxilApi). Used for dev, e2e and
 * design work until the `noxil.*` gateway methods are wired end to end.
 * Mirrors docs/noxil-api.md semantics:
 * - default state is the unlocked build: plan "open", gating false.
 * - keys are masked on list (`sk-...cdef`), full secrets never come back.
 * - sync versions start at 1 on first push; stale baseVersion conflicts.
 */
import {
  NOXIL_FEATURE_IDS,
  NOXIL_PROVIDER_ID_PATTERN,
  NOXIL_SYNC_KEY_PREFIX,
  type NoxilApi,
  type NoxilConnector,
  type NoxilEntitlement,
  type NoxilKeyInfo,
  type NoxilSyncCollectionInfo,
  type NoxilSyncPullResult,
  type NoxilSyncStatus,
  type NoxilTemplate,
  type NoxilUpdateChannel,
  type NoxilUpdateCheckResult,
} from "./contract.ts";

function contractError(code: string, details?: Record<string, unknown>): Error {
  const error = new Error(code);
  (error as { code?: string }).code = code;
  if (details) {
    (error as { details?: Record<string, unknown> }).details = details;
  }
  return error;
}

export function maskHint(secret: string): string {
  const tail = secret.slice(-4);
  const head = secret.startsWith("sk-") ? "sk-" : secret.slice(0, 2);
  return `${head}...${tail}`;
}

export type MockNoxilOptions = {
  /** Simulate NOXIL_FEATURE_GATING=1 (default false = everything unlocked). */
  gating?: boolean;
};

export function createMockNoxilApi(options: MockNoxilOptions = {}): NoxilApi {
  const gating = options.gating === true;
  const entitlement: NoxilEntitlement = gating
    ? { plan: "free", status: "none", gating: true, features: [] }
    : { plan: "open", status: "active", gating: false, features: [...NOXIL_FEATURE_IDS] };

  const keys = new Map<string, string>();
  let syncSignedIn = false;
  let syncEmail: string | undefined;
  let syncHasPassphrase = false;
  const syncCollections = new Map<string, { version: number; updatedAt: number; data: unknown }>();
  let pendingCode: { email: string; code: string } | undefined;

  const templates: NoxilTemplate[] = [];
  const connectors: NoxilConnector[] = [];

  const status = (): NoxilEntitlement => ({ ...entitlement, features: [...entitlement.features] });

  return {
    async licenseStatus() {
      return status();
    },
    async licenseActivate(token: string) {
      if (typeof token !== "string" || !token.startsWith("nx1.") || token.split(".").length !== 3) {
        throw contractError("malformed");
      }
      if (!gating) {
        return status();
      }
      entitlement.plan = "pro";
      entitlement.status = "active";
      entitlement.features = [...NOXIL_FEATURE_IDS];
      entitlement.validUntil = Math.floor(Date.now() / 1000) + 30 * 24 * 3600;
      return status();
    },
    async licenseRefresh() {
      return status();
    },
    async licensePortal() {
      throw contractError("UNAVAILABLE");
    },

    async keysList(): Promise<NoxilKeyInfo[]> {
      return [...keys.entries()]
        .filter(([provider]) => !provider.startsWith(NOXIL_SYNC_KEY_PREFIX))
        .map(([provider, secret]) => ({ provider, hint: maskHint(secret) }));
    },
    async keysSave(provider: string, secret: string) {
      if (!NOXIL_PROVIDER_ID_PATTERN.test(provider)) {
        throw contractError("invalid_provider");
      }
      if (provider.startsWith(NOXIL_SYNC_KEY_PREFIX)) {
        throw contractError("reserved_provider");
      }
      if (typeof secret !== "string" || secret.length === 0) {
        throw contractError("invalid_secret");
      }
      keys.set(provider, secret);
      return { ok: true as const };
    },
    async keysTest(provider: string) {
      if (!keys.has(provider)) {
        return { ok: false, error: "not_found" };
      }
      return { ok: true };
    },
    async keysRemove(provider: string) {
      keys.delete(provider);
      return { ok: true as const };
    },

    async syncStatus(): Promise<NoxilSyncStatus> {
      if (!syncSignedIn) {
        return { signedIn: false, hasPassphrase: syncHasPassphrase };
      }
      const collections: NoxilSyncCollectionInfo[] = [...syncCollections.entries()].map(
        ([name, entry]) => ({ name, version: entry.version, updatedAt: entry.updatedAt }),
      );
      return { signedIn: true, hasPassphrase: syncHasPassphrase, collections };
    },
    async syncRequestCode(email: string) {
      if (!/^\S+@\S+\.\S+$/.test(email)) {
        throw contractError("invalid_email");
      }
      // Dev mock: the code is deterministic so e2e can complete the flow.
      pendingCode = { email, code: "123456" };
      return { ok: true as const };
    },
    async syncVerifyCode(email: string, code: string) {
      if (!pendingCode || pendingCode.email !== email || pendingCode.code !== code) {
        throw contractError("invalid_code");
      }
      pendingCode = undefined;
      syncSignedIn = true;
      syncEmail = email;
      return { ok: true as const };
    },
    async syncSetPassphrase(passphrase: string) {
      if (typeof passphrase !== "string" || passphrase.length < 8) {
        throw contractError("passphrase_too_short");
      }
      syncHasPassphrase = true;
      return { ok: true as const };
    },
    async syncSignOut() {
      syncSignedIn = false;
      syncEmail = undefined;
      return { ok: true as const };
    },
    async syncPush(collection: string, data: unknown, baseVersion: number) {
      if (!syncSignedIn) {
        throw contractError("not_signed_in");
      }
      const current = syncCollections.get(collection);
      const currentVersion = current?.version ?? 0;
      if (baseVersion !== currentVersion) {
        throw contractError("conflict", {
          code: "version_conflict",
          version: currentVersion,
        });
      }
      const version = currentVersion + 1;
      syncCollections.set(collection, { version, updatedAt: Date.now(), data });
      return { version };
    },
    async syncPull(collection: string): Promise<NoxilSyncPullResult> {
      if (!syncSignedIn) {
        throw contractError("not_signed_in");
      }
      const current = syncCollections.get(collection);
      if (!current) {
        return { version: 0, data: null };
      }
      return { version: current.version, data: current.data };
    },

    async templatesList() {
      return { templates: [...templates] };
    },
    async templatesInstantiate(id, opts = {}) {
      const template = templates.find((entry) => entry.id === id);
      if (!template) {
        throw contractError("not_found");
      }
      return {
        cronAdd: {
          template: template.id,
          cron: opts.cron ?? template.cron,
          tz: opts.tz ?? "UTC",
          vars: { ...Object.fromEntries(template.vars.map((v) => [v.key, v.default ?? ""])), ...opts.vars },
        },
      };
    },

    async connectorsList() {
      return { connectors: [...connectors] };
    },

    async updateCheck(_channel?: NoxilUpdateChannel): Promise<NoxilUpdateCheckResult> {
      return { status: "up-to-date" };
    },
  };
}
