import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkForNoxilUpdate } from "./check.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
function signed(version: string, key = privateKey) {
  const b = Buffer.from(JSON.stringify({ channel: "stable", version, url: "https://dl.noxil.invalid/x", sha256: "a".repeat(64), notes: "n" }));
  return { manifest: b.toString("base64url"), signature: sign(null, b, key).toString("base64url") };
}
const srv = (body: unknown): typeof fetch => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;
const run = (body: unknown, key: string = pem) =>
  checkForNoxilUpdate({ baseUrl: "https://s.noxil.invalid", currentVersion: "1.0.0", channel: "stable", pinnedPublicKeyPem: key, fetchFn: srv(body) });

describe("noxil update check", () => {
  it("reports verified newer versions", async () => {
    expect((await run({ latest: "1.1.0", signed: signed("1.1.0") })).status).toBe("available");
  });
  it("says up to date", async () => {
    expect((await run({ latest: null })).status).toBe("up-to-date");
  });
  it("refuses unsigned, wrong-key, downgrade and unpinned", async () => {
    expect(await run({ latest: "1.1.0" })).toEqual({ status: "unverified", reason: "bad_signature" });
    expect(await run({ latest: "1.1.0", signed: signed("1.1.0", generateKeyPairSync("ed25519").privateKey) })).toEqual({ status: "unverified", reason: "bad_signature" });
    expect(await run({ latest: "0.9.0", signed: signed("0.9.0") })).toEqual({ status: "unverified", reason: "version_not_newer" });
    expect(await run({ latest: "1.1.0", signed: signed("1.1.0") }, "")).toEqual({ status: "unverified", reason: "no_pinned_key" });
  });
});
