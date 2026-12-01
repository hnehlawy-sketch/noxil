import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { artifactMatches, sha256Hex, verifySignedManifest } from "./verify.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
const file = Buffer.from("noxil-binary");
function mk(extra: object = {}, key = privateKey) {
  const b = Buffer.from(JSON.stringify({ channel: "stable", version: "1.0.1", url: "https://dl.noxil.invalid/a", sha256: sha256Hex(file), ...extra }));
  return { manifest: b.toString("base64url"), signature: sign(null, b, key).toString("base64url") };
}

describe("noxil update verify", () => {
  it("accepts a valid manifest and matching artifact only", () => {
    const m = verifySignedManifest(mk(), pem);
    expect(m !== null).toBe(true);
    expect(artifactMatches(m!, file)).toBe(true);
    expect(artifactMatches(m!, Buffer.from("tampered"))).toBe(false);
  });
  it("rejects wrong key, http url, bad hash, garbage", () => {
    expect(verifySignedManifest(mk({}, generateKeyPairSync("ed25519").privateKey), pem)).toBe(null);
    expect(verifySignedManifest(mk({ url: "http://x" }), pem)).toBe(null);
    expect(verifySignedManifest(mk({ sha256: "zz" }), pem)).toBe(null);
    expect(verifySignedManifest({ manifest: "!", signature: "!" }, pem)).toBe(null);
  });
});
