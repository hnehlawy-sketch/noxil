import { execFile } from "node:child_process";
import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/**
 * Provider API keys (OpenAI, Anthropic, Gemini ...) are stored only on the user's device.
 * They never go to the Noxil server. Preferred backend: the OS keychain.
 * Fallback: an AES-256-GCM encrypted blob whose key is derived from a user passphrase (scrypt).
 */
export type NoxilKeyBackend = {
  readonly kind: "macos-keychain" | "libsecret" | "windows-dpapi" | "passphrase-file";
  get(provider: string): Promise<string | null>;
  set(provider: string, secret: string): Promise<void>;
  delete(provider: string): Promise<void>;
  list(): Promise<string[]>;
};

export const NOXIL_KEY_SERVICE = "ai.noxil.provider-keys";

export function validProviderId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id);
}

/** Index of provider ids only (no secrets), so list() works on keychains that cannot enumerate. */
export type NoxilKeyIndexStore = { read(): Promise<string[]>; write(ids: string[]): Promise<void> };

export function createMacosKeychainBackend(index: NoxilKeyIndexStore): NoxilKeyBackend {
  return {
    kind: "macos-keychain",
    async get(p) {
      try {
        const { stdout } = await execFileAsync("security", ["find-generic-password", "-s", NOXIL_KEY_SERVICE, "-a", p, "-w"]);
        return stdout.replace(/\n$/, "");
      } catch {
        return null;
      }
    },
    async set(p, secret) {
      // `-U` updates in place. The secret goes through argv briefly; acceptable on macOS local user session,
      // documented limitation (a native addon would avoid it).
      await execFileAsync("security", ["add-generic-password", "-U", "-s", NOXIL_KEY_SERVICE, "-a", p, "-w", secret]);
      const ids = new Set(await index.read());
      ids.add(p);
      await index.write([...ids].toSorted());
    },
    async delete(p) {
      await execFileAsync("security", ["delete-generic-password", "-s", NOXIL_KEY_SERVICE, "-a", p]).catch(() => undefined);
      await index.write((await index.read()).filter((x) => x !== p));
    },
    list: () => index.read(),
  };
}

/**
 * Windows adapter: Data Protection API, scope CurrentUser (only this Windows user on this machine can decrypt).
 * The secret is passed to PowerShell through stdin, never argv. Only the DPAPI ciphertext (base64) is stored,
 * one file per provider, via `files`.
 */
export type NoxilCipherFiles = {
  read(provider: string): Promise<string | null>;
  write(provider: string, b64: string): Promise<void>;
  remove(provider: string): Promise<void>;
  list(): Promise<string[]>;
};

export const DPAPI_PROTECT_SCRIPT =
  "Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd(); " +
  "$b=[System.Text.Encoding]::UTF8.GetBytes($s); " +
  "[Convert]::ToBase64String([System.Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))";
export const DPAPI_UNPROTECT_SCRIPT =
  "Add-Type -AssemblyName System.Security; $s=[Console]::In.ReadToEnd().Trim(); " +
  "$b=[System.Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($s),$null,'CurrentUser'); " +
  "[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($b))";

export type NoxilPowershellRunner = (script: string, stdin: string) => Promise<string>;

export function defaultPowershellRunner(): NoxilPowershellRunner {
  return (script, stdin) =>
    new Promise((resolve, reject) => {
      const child = execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", script],
        { windowsHide: true },
        (err, stdout) => (err ? reject(err) : resolve(stdout)),
      );
      child.stdin?.end(stdin);
    });
}

export function createWindowsDpapiBackend(files: NoxilCipherFiles, run: NoxilPowershellRunner = defaultPowershellRunner()): NoxilKeyBackend {
  return {
    kind: "windows-dpapi",
    async get(p) {
      const b64 = await files.read(p);
      if (!b64) return null;
      try {
        return await run(DPAPI_UNPROTECT_SCRIPT, b64);
      } catch {
        return null; // other Windows user or corrupted file
      }
    },
    async set(p, secret) {
      const b64 = (await run(DPAPI_PROTECT_SCRIPT, secret)).trim();
      if (!/^[A-Za-z0-9+/=]+$/.test(b64)) throw new Error("dpapi protect failed");
      await files.write(p, b64);
    },
    delete: (p) => files.remove(p),
    list: () => files.list(),
  };
}

export function createLibsecretBackend(index: NoxilKeyIndexStore): NoxilKeyBackend {
  return {
    kind: "libsecret",
    async get(p) {
      try {
        const { stdout } = await execFileAsync("secret-tool", ["lookup", "service", NOXIL_KEY_SERVICE, "account", p]);
        return stdout || null;
      } catch {
        return null;
      }
    },
    async set(p, secret) {
      await new Promise<void>((resolve, reject) => {
        const child = execFile("secret-tool", ["store", "--label", `Noxil ${p} key`, "service", NOXIL_KEY_SERVICE, "account", p], (err) => (err ? reject(err) : resolve()));
        child.stdin?.end(secret); // secret via stdin, not argv
      });
      const ids = new Set(await index.read());
      ids.add(p);
      await index.write([...ids].toSorted());
    },
    async delete(p) {
      await execFileAsync("secret-tool", ["clear", "service", NOXIL_KEY_SERVICE, "account", p]).catch(() => undefined);
      await index.write((await index.read()).filter((x) => x !== p));
    },
    list: () => index.read(),
  };
}

type Blob = { v: 1; salt: string; iv: string; tag: string; data: string };

export type NoxilBlobStore = { read(): Promise<string | null>; write(blob: string): Promise<void> };

/** Encrypted file fallback (headless servers, Windows until DPAPI adapter lands). */
export function createPassphraseBackend(store: NoxilBlobStore, passphrase: string): NoxilKeyBackend {
  async function load(): Promise<Record<string, string>> {
    const raw = await store.read();
    if (!raw) return {};
    const b = JSON.parse(raw) as Blob;
    const key = await scryptAsync(passphrase, Buffer.from(b.salt, "base64"), 32);
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(b.iv, "base64"));
    d.setAuthTag(Buffer.from(b.tag, "base64"));
    const plain = Buffer.concat([d.update(Buffer.from(b.data, "base64")), d.final()]); // throws on wrong passphrase
    return JSON.parse(plain.toString("utf8")) as Record<string, string>;
  }
  async function save(map: Record<string, string>): Promise<void> {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const key = await scryptAsync(passphrase, salt, 32);
    const c = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([c.update(JSON.stringify(map), "utf8"), c.final()]);
    const blob: Blob = { v: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: data.toString("base64") };
    await store.write(JSON.stringify(blob));
  }
  return {
    kind: "passphrase-file",
    async get(p) { return (await load())[p] ?? null; },
    async set(p, s) { const m = await load(); m[p] = s; await save(m); },
    async delete(p) { const m = await load(); delete m[p]; await save(m); },
    async list() { return Object.keys(await load()).toSorted(); },
  };
}

export type NoxilKeyManager = {
  backendKind: NoxilKeyBackend["kind"];
  save(provider: string, secret: string): Promise<void>;
  /** Returns only a masked hint, never the secret, for display in a UI. */
  listMasked(): Promise<Array<{ provider: string; hint: string }>>;
  /** For the gateway internals only. Never expose over the wire. */
  resolve(provider: string): Promise<string | null>;
  remove(provider: string): Promise<void>;
};

export function maskSecret(secret: string): string {
  return secret.length <= 8 ? "****" : `${secret.slice(0, 3)}...${secret.slice(-4)}`;
}

export function createNoxilKeyManager(backend: NoxilKeyBackend): NoxilKeyManager {
  return {
    backendKind: backend.kind,
    async save(provider, secret) {
      if (!validProviderId(provider)) throw new Error("invalid provider id");
      if (!secret.trim()) throw new Error("empty key");
      await backend.set(provider, secret.trim());
    },
    async listMasked() {
      const out: Array<{ provider: string; hint: string }> = [];
      for (const provider of await backend.list()) {
        const s = await backend.get(provider);
        if (s) out.push({ provider, hint: maskSecret(s) });
      }
      return out;
    },
    resolve: (p) => backend.get(p),
    remove: (p) => backend.delete(p),
  };
}
