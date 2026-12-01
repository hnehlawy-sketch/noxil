import { decryptSyncBlob, encryptSyncBlob } from "./crypto.js";

/**
 * Sync client. Talks to the Noxil license/sync server. Content is encrypted here with the user's passphrase
 * before upload; the server only ever sees opaque blobs. Network and secret storage are injected.
 */
export type NoxilSyncSecrets = {
  get(name: "session" | "passphrase"): Promise<string | null>;
  set(name: "session" | "passphrase", value: string): Promise<void>;
  clear(name: "session" | "passphrase"): Promise<void>;
};

export type NoxilSyncClientOptions = { baseUrl: string; secrets: NoxilSyncSecrets; fetchFn?: typeof fetch };

export class NoxilSyncError extends Error {
  code: string;
  status: number;
  serverVersion: number | undefined;
  constructor(code: string, status = 0, serverVersion?: number) {
    super(code);
    this.code = code;
    this.status = status;
    this.serverVersion = serverVersion;
  }
}

export function createSyncClient(opts: NoxilSyncClientOptions) {
  const f = opts.fetchFn ?? fetch;
  const base = opts.baseUrl.replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(base)) {
    throw new Error("sync server must use https");
  }

  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, auth = true) {
    const h: Record<string, string> = { "content-type": "application/json", ...headers };
    if (auth) {
      const s = await opts.secrets.get("session");
      if (!s) throw new NoxilSyncError("not_signed_in", 401);
      h.authorization = `Bearer ${s}`;
    }
    const r = await f(base + path, { method, headers: h, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: r.status, j };
  }

  return {
    async requestCode(email: string): Promise<void> {
      const r = await call("POST", "/v1/auth/login", { email }, {}, false);
      if (r.status !== 200) throw new NoxilSyncError(String(r.j.error ?? "login_failed"), r.status);
    },
    async verifyCode(email: string, code: string): Promise<void> {
      const r = await call("POST", "/v1/auth/verify", { email, code }, {}, false);
      if (r.status !== 200 || typeof r.j.session !== "string") throw new NoxilSyncError(String(r.j.error ?? "verify_failed"), r.status);
      await opts.secrets.set("session", r.j.session);
    },
    async signOut(): Promise<void> {
      await opts.secrets.clear("session");
    },
    async setPassphrase(passphrase: string): Promise<void> {
      if (passphrase.length < 8) throw new NoxilSyncError("passphrase_too_short");
      await opts.secrets.set("passphrase", passphrase);
    },
    async status(): Promise<{ signedIn: boolean; hasPassphrase: boolean; collections?: Array<{ name: string; version: number; updatedAt: number }> }> {
      const signedIn = !!(await opts.secrets.get("session"));
      const hasPassphrase = !!(await opts.secrets.get("passphrase"));
      if (!signedIn) return { signedIn, hasPassphrase };
      const r = await call("GET", "/v1/sync");
      if (r.status === 401) { await opts.secrets.clear("session"); return { signedIn: false, hasPassphrase }; }
      if (r.status !== 200) throw new NoxilSyncError(String(r.j.error ?? "status_failed"), r.status);
      return { signedIn, hasPassphrase, collections: r.j.collections as Array<{ name: string; version: number; updatedAt: number }> };
    },
    /** Upload. `baseVersion` is the version you last pulled (0 for a new collection); a mismatch throws version_conflict. */
    async push(collection: string, data: unknown, baseVersion: number): Promise<number> {
      const pass = await opts.secrets.get("passphrase");
      if (!pass) throw new NoxilSyncError("no_passphrase");
      const blob = await encryptSyncBlob(Buffer.from(JSON.stringify(data)), pass, collection, baseVersion + 1);
      const r = await call("PUT", `/v1/sync/${collection}`, { blob }, { "if-match": String(baseVersion) });
      if (r.status === 409) throw new NoxilSyncError("version_conflict", 409, Number(r.j.version));
      if (r.status !== 200) throw new NoxilSyncError(String(r.j.error ?? "push_failed"), r.status);
      return Number(r.j.version);
    },
    async pull(collection: string): Promise<{ version: number; data: unknown } | null> {
      const pass = await opts.secrets.get("passphrase");
      if (!pass) throw new NoxilSyncError("no_passphrase");
      const r = await call("GET", `/v1/sync/${collection}`);
      if (r.status === 404) return null;
      if (r.status !== 200) throw new NoxilSyncError(String(r.j.error ?? "pull_failed"), r.status);
      const version = Number(r.j.version);
      try {
        return { version, data: JSON.parse((await decryptSyncBlob(String(r.j.blob), pass, collection, version)).toString("utf8")) };
      } catch {
        throw new NoxilSyncError("wrong_passphrase_or_tampered");
      }
    },
  };
}
