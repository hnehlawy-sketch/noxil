import { describe, expect, it } from "vitest";
import { DPAPI_PROTECT_SCRIPT, createNoxilKeyManager, createPassphraseBackend, createWindowsDpapiBackend, maskSecret } from "./keystore.js";

function memStore() {
  let blob: string | null = null;
  return { read: async () => blob, write: async (b: string) => { blob = b; }, peek: () => blob };
}

describe("noxil key manager (passphrase backend)", () => {
  it("round-trips keys, masks them and never stores plaintext", async () => {
    const store = memStore();
    const km = createNoxilKeyManager(createPassphraseBackend(store, "correct horse"));
    await km.save("openai", "sk-test-1234567890abcdef");
    expect(await km.resolve("openai")).toBe("sk-test-1234567890abcdef");
    expect(await km.listMasked()).toEqual([{ provider: "openai", hint: "sk-...cdef" }]);
    expect(store.peek()!.includes("sk-test")).toBe(false);
    await km.remove("openai");
    expect(await km.resolve("openai")).toBe(null);
  });
  it("fails with a wrong passphrase", async () => {
    const store = memStore();
    await createNoxilKeyManager(createPassphraseBackend(store, "right")).save("x", "secretvalue123");
    let threw = false;
    try { await createPassphraseBackend(store, "wrong").get("x"); } catch { threw = true; }
    expect(threw).toBe(true);
  });
  it("rejects bad provider ids and masks short secrets", async () => {
    const km = createNoxilKeyManager(createPassphraseBackend(memStore(), "p"));
    let threw = false;
    try { await km.save("../etc", "abc"); } catch { threw = true; }
    expect(threw).toBe(true);
    expect(maskSecret("abc")).toBe("****");
  });
});

describe("windows dpapi backend (fake PowerShell, real logic only)", () => {
  it("sends the secret through stdin, stores only ciphertext, and fails closed on decrypt errors", async () => {
    const files = new Map<string, string>();
    const calls: Array<{ script: string; stdin: string }> = [];
    const run = async (script: string, stdin: string) => {
      calls.push({ script, stdin });
      if (script === DPAPI_PROTECT_SCRIPT) return `${Buffer.from(`enc:${stdin}`).toString("base64")}\r\n`;
      const dec = Buffer.from(stdin, "base64").toString();
      if (!dec.startsWith("enc:")) throw new Error("bad data");
      return dec.slice(4);
    };
    const backend = createWindowsDpapiBackend(
      { read: async (p) => files.get(p) ?? null, write: async (p, b) => void files.set(p, b), remove: async (p) => void files.delete(p), list: async () => [...files.keys()] },
      run,
    );
    const km = createNoxilKeyManager(backend);
    await km.save("anthropic", "sk-ant-secret-0000");
    expect(await km.resolve("anthropic")).toBe("sk-ant-secret-0000");
    expect(calls.every((c) => !c.script.includes("sk-ant"))).toBe(true); // never in the command line
    expect([...files.values()].some((v) => v.includes("sk-ant"))).toBe(false);
    files.set("anthropic", "bm90LWRwYXBp"); // not decryptable
    expect(await km.resolve("anthropic")).toBe(null);
  });
});
