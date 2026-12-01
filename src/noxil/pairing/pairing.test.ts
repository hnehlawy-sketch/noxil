import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NoxilPairingError, openPairingStore, pairingQrPayload } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-pair-test-"));

describe("pairing", () => {
  it("issues QR-shaped payloads and validates the address", () => {
    const s = openPairingStore(tmp());
    expect(() => s.issue("nope")).toThrow(NoxilPairingError);
    const { code, expiresAt } = s.issue("ws://192.168.1.10:18789");
    const qr = JSON.parse(pairingQrPayload("ws://192.168.1.10:18789", code, expiresAt));
    expect(qr).toMatchObject({ v: 1, type: "noxil-pair", url: "ws://192.168.1.10:18789", code });
  });
  it("redeem is single-use and yields a persistent device credential", () => {
    const dir = tmp();
    const s = openPairingStore(dir);
    const { code } = s.issue("ws://10.0.0.2:18789");
    const r = s.redeem(code, "hani-pixel");
    expect(r.deviceToken).toMatch(/^noxil_dev_/);
    expect(() => s.redeem(code)).toThrow(/unknown/);
    expect(openPairingStore(dir).authenticate(r.deviceToken)?.id).toBe(r.deviceId);
  });
  it("revoke kills the token; expiry enforced; hashes never listed", () => {
    const s = openPairingStore(tmp());
    const { code } = s.issue("http://localhost:18789");
    const r = s.redeem(code);
    expect(s.listDevices()[0]).not.toHaveProperty("tokenHash");
    expect(s.revokeDevice(r.deviceId)).toBe(true);
    expect(s.authenticate(r.deviceToken)).toBeNull();
    const expired = s.issue("ws://x:1", -1);
    expect(() => s.redeem(expired.code)).toThrow(/expired/);
  });
});
