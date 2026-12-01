import { describe, expect, it } from "vitest";
import { decryptSyncBlob, encryptSyncBlob } from "./crypto.js";

const data = Buffer.from(JSON.stringify({ memory: ["likes tea"] }));

async function fails(p: Promise<unknown>): Promise<boolean> {
  try { await p; return false; } catch { return true; }
}

describe("noxil sync crypto", () => {
  it("round-trips and hides plaintext", async () => {
    const blob = await encryptSyncBlob(data, "pass", "memory", 1);
    expect(Buffer.from(blob, "base64").toString().includes("tea")).toBe(false);
    expect((await decryptSyncBlob(blob, "pass", "memory", 1)).toString()).toBe(data.toString());
  });
  it("rejects wrong passphrase, other collection, other version, tampering", async () => {
    const blob = await encryptSyncBlob(data, "pass", "memory", 2);
    expect(await fails(decryptSyncBlob(blob, "nope", "memory", 2))).toBe(true);
    expect(await fails(decryptSyncBlob(blob, "pass", "settings", 2))).toBe(true);
    expect(await fails(decryptSyncBlob(blob, "pass", "memory", 1))).toBe(true);
    const env = JSON.parse(Buffer.from(blob, "base64").toString());
    env.ct = Buffer.from("x".repeat(data.length)).toString("base64");
    expect(await fails(decryptSyncBlob(Buffer.from(JSON.stringify(env)).toString("base64"), "pass", "memory", 2))).toBe(true);
  });
  it("uses a fresh salt and iv each time", async () => {
    expect(await encryptSyncBlob(data, "p", "c", 1)).not.toBe(await encryptSyncBlob(data, "p", "c", 1));
  });
});
