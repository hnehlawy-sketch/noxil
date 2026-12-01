import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hasNoxilFeature,
  resolveNoxilEntitlement,
  verifyNoxilToken,
  type NoxilLicensePayload,
} from "./token.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const keys = { k1: publicKey.export({ type: "spki", format: "pem" }).toString() };
const DAY = 86_400;

function mint(p: Partial<NoxilLicensePayload> = {}, priv = privateKey): string {
  const payload: NoxilLicensePayload = {
    v: 1, kid: "k1", sub: "acct1", plan: "pro", features: ["encrypted-sync", "bogus"],
    iat: 1000, exp: 1000 + 30 * DAY, ...p,
  };
  const bytes = Buffer.from(JSON.stringify(payload));
  return `nx1.${bytes.toString("base64url")}.${sign(null, bytes, priv).toString("base64url")}`;
}

describe("noxil license token", () => {
  it("verifies a valid token and ignores unknown features", () => {
    const r = verifyNoxilToken(mint(), keys);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const ent = resolveNoxilEntitlement(r.payload, 2000);
      expect(ent.status).toBe("active");
      expect(hasNoxilFeature(ent, "encrypted-sync")).toBe(true);
      expect(ent.features.size).toBe(1);
    }
  });
  it("rejects tampered payload and wrong key", () => {
    const t = mint().split(".");
    const forged = Buffer.from(JSON.stringify({ v: 1, kid: "k1", sub: "x", plan: "pro", features: [], iat: 1, exp: 9e9 }));
    expect(verifyNoxilToken(`nx1.${forged.toString("base64url")}.${t[2]}`, keys)).toEqual({ ok: false, error: "bad-signature" });
    const other = generateKeyPairSync("ed25519").privateKey;
    expect(verifyNoxilToken(mint({}, other), keys)).toEqual({ ok: false, error: "bad-signature" });
    expect(verifyNoxilToken(mint({ kid: "zz" }), keys)).toEqual({ ok: false, error: "unknown-key" });
    expect(verifyNoxilToken("garbage", keys)).toEqual({ ok: false, error: "malformed" });
  });
  it("applies offline grace then drops to free", () => {
    const r = verifyNoxilToken(mint({ graceDays: 3 }), keys);
    if (!r.ok) throw new Error("bad");
    const exp = r.payload.exp;
    expect(resolveNoxilEntitlement(r.payload, exp + 2 * DAY).status).toBe("grace");
    expect(resolveNoxilEntitlement(r.payload, exp + 4 * DAY)).toMatchObject({ plan: "free", status: "expired" });
  });
  it("guards against clock rollback and caps grace at 14 days", () => {
    const r = verifyNoxilToken(mint({ graceDays: 999 }), keys);
    if (!r.ok) throw new Error("bad");
    expect(resolveNoxilEntitlement(r.payload, r.payload.exp - DAY, r.payload.exp + 20 * DAY).status).toBe("expired");
    expect(resolveNoxilEntitlement(r.payload, r.payload.exp + 15 * DAY).status).toBe("expired");
  });
  it("enforces device binding", () => {
    expect(verifyNoxilToken(mint({ deviceId: "a" }), keys, { deviceId: "b" })).toEqual({ ok: false, error: "device-mismatch" });
  });
});
