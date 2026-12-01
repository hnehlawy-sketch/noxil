import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export class NoxilPairingError extends Error {
  readonly code: "invalid_params" | "expired" | "not_found";
  constructor(code: NoxilPairingError["code"], message: string) {
    super(message);
    this.name = "NoxilPairingError";
    this.code = code;
  }
}

type PairingCode = {
  id: string;
  codeHash: string;
  address: string;
  expiresAt: number;
};

type Device = { id: string; label: string; tokenHash: string; createdAt: string; lastSeenAt?: string; revokedAt?: string };

/** Short-lived setup codes live in memory only (5 min, single-use). Issued device tokens persist hashed. */
export function openPairingStore(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const devicesFile = path.join(dir, "devices.json");
  const codes: PairingCode[] = [];
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const loadDevices = (): Device[] => {
    try {
      return (JSON.parse(fs.readFileSync(devicesFile, "utf8")) as { devices: Device[] }).devices ?? [];
    } catch { return []; }
  };
  const saveDevices = (devices: Device[]) => {
    const tmp = `${devicesFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ devices }));
    fs.renameSync(tmp, devicesFile);
  };

  return {
    /** Issue a short-lived single-use setup code. Returns the code ONCE; only its hash is kept. */
    issue(address: string, ttlSeconds = 300): { code: string; expiresAt: string } {
      if (!/^wss?:\/\/|^https?:\/\//.test(address)) throw new NoxilPairingError("invalid_params", "address must be a ws(s) or http(s) URL the phone can reach");
      const code = randomBytes(5).toString("base64url"); // 7 chars, easy to read off a screen if scanned manually
      codes.push({ id: randomUUID(), codeHash: hash(code), address, expiresAt: Date.now() + ttlSeconds * 1000 });
      return { code, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
    },
    /** Redeem a setup code for a long-lived device token. Single-use: the code is destroyed either way. */
    redeem(code: string, label = "android"): { deviceToken: string; address: string; deviceId: string } {
      const now = Date.now();
      const idx = codes.findIndex((c) => c.codeHash === hash(code));
      if (idx === -1) throw new NoxilPairingError("not_found", "unknown setup code");
      const [entry] = codes.splice(idx, 1); // single-use
      if (entry!.expiresAt < now) throw new NoxilPairingError("expired", "setup code expired; issue a new one");
      const devices = loadDevices();
      const deviceToken = `noxil_dev_${randomBytes(24).toString("base64url")}`;
      const device: Device = { id: randomUUID(), label, tokenHash: hash(deviceToken), createdAt: new Date().toISOString() };
      devices.push(device);
      saveDevices(devices);
      return { deviceToken, address: entry!.address, deviceId: device.id };
    },
    /** Validate a device token (gateway auth hook). */
    authenticate(deviceToken: string): Device | null {
      const d = loadDevices().find((x) => x.tokenHash === hash(deviceToken) && !x.revokedAt);
      return d ?? null;
    },
    listDevices(): Array<Omit<Device, "tokenHash">> {
      return loadDevices().map(({ tokenHash: _t, ...d }) => d);
    },
    revokeDevice(id: string): boolean {
      const devices = loadDevices();
      const d = devices.find((x) => x.id === id);
      if (!d || d.revokedAt) return false;
      d.revokedAt = new Date().toISOString();
      saveDevices(devices);
      return true;
    },
  };
}

export type NoxilPairingStore = ReturnType<typeof openPairingStore>;

/** QR payload: the exact string to encode (46654343). */
export function pairingQrPayload(address: string, code: string, expiresAt: string): string {
  return JSON.stringify({ v: 1, type: "noxil-pair", url: address, code, exp: expiresAt });
}
