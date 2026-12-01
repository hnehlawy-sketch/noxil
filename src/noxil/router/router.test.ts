import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NoxilRegistryError, openProviderRegistry, validateProviderDraft } from "./registry.js";
import { completeWithFallback, generateWithFallback, routeCandidates, NoxilRouterError } from "./router.js";
import { NoxilDriverError } from "./drivers.js";

function registry() {
  return openProviderRegistry(fs.mkdtempSync(path.join(os.tmpdir(), "noxil-router-test-")));
}

function seeded() {
  const r = registry();
  r.add({ id: "local-llama", driver: "ollama", models: { text: ["llama3.1:8b"] } });
  r.add({ id: "openai", driver: "openai-compatible", baseUrl: "https://api.openai.com", keyProvider: "openai", models: { text: ["gpt-4o-mini"], image: ["gpt-image-1"] }, costTier: 2 });
  r.add({ id: "claude", driver: "anthropic", keyProvider: "anthropic", models: { text: ["claude-sonnet-4-5"] }, costTier: 3 });
  return r;
}

describe("provider registry", () => {
  it("add/get/update/remove with persistence", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-router-test-"));
    const r1 = openProviderRegistry(dir);
    r1.add({ id: "local-llama", driver: "ollama", models: { text: ["llama3.1:8b"] } });
    const r2 = openProviderRegistry(dir);
    expect(r2.get("local-llama")?.baseUrl).toBe("http://127.0.0.1:11434");
    expect(r2.get("local-llama")?.costTier).toBe(0);
    r2.update("local-llama", { enabled: false });
    expect(r2.get("local-llama")?.enabled).toBe(false);
    expect(r2.remove("local-llama")).toBe(true);
    expect(r2.list().length).toBe(0);
  });

  it("rejects bad drafts", () => {
    expect(() => validateProviderDraft({ id: "Bad ID!", driver: "ollama", models: { text: ["x"] } })).toThrow(NoxilRegistryError);
    expect(() => validateProviderDraft({ id: "ok", driver: "openai-compatible", models: { text: ["x"] } })).toThrow(/baseUrl/);
    expect(() => validateProviderDraft({ id: "ok", driver: "openai-compatible", baseUrl: "http://evil.example.com", keyProvider: "k", models: { text: ["x"] } })).toThrow(/https/);
    expect(() => validateProviderDraft({ id: "ok", driver: "anthropic", models: { text: ["x"] } })).toThrow(/keyProvider/);
    expect(() => validateProviderDraft({ id: "ok", driver: "ollama", models: {} })).toThrow(/at least one capability/);
  });

  it("rejects duplicate ids", () => {
    const r = seeded();
    expect(() => r.add({ id: "openai", driver: "ollama", models: { text: ["x"] } })).toThrow(/already exists/);
  });
});

describe("routeCandidates", () => {
  it("orders cheapest-first, locals before paid", () => {
    const c = routeCandidates(seeded(), "text");
    expect(c.map((x) => x.providerId)).toEqual(["local-llama", "openai", "claude"]);
    expect(c[0]!.local).toBe(true);
  });
  it("filters by capability and maxCostTier and provider", () => {
    const r = seeded();
    expect(routeCandidates(r, "image").map((x) => x.providerId)).toEqual(["openai"]);
    expect(routeCandidates(r, "video").length).toBe(0);
    expect(routeCandidates(r, "text", { maxCostTier: 0 }).map((x) => x.providerId)).toEqual(["local-llama"]);
    expect(routeCandidates(r, "text", { provider: "claude" }).map((x) => x.providerId)).toEqual(["claude"]);
  });
});

describe("completeWithFallback", () => {
  const msgs = [{ role: "user" as const, content: "hi" }];

  it("returns first success with attempts trail", async () => {
    const res = await completeWithFallback(
      { registry: seeded(), resolveKey: async () => "k", callChat: async (p) => ({ content: `ok from ${p.id}`, model: "m" }) },
      { messages: msgs },
    );
    expect(res.providerId).toBe("local-llama");
    expect(res.attempts.length).toBe(1);
    expect(res.attempts[0]!.ok).toBe(true);
  });

  it("falls back on failure and records every attempt", async () => {
    const res = await completeWithFallback(
      {
        registry: seeded(),
        resolveKey: async () => "k",
        callChat: async (p) => {
          if (p.id === "local-llama") throw new NoxilDriverError("network", "connection refused");
          return { content: `ok from ${p.id}`, model: "m" };
        },
      },
      { messages: msgs },
    );
    expect(res.providerId).toBe("openai");
    expect(res.attempts.length).toBe(2);
    expect(res.attempts[0]).toMatchObject({ providerId: "local-llama", ok: false, errorCode: "network" });
  });

  it("skips providers whose key is missing", async () => {
    const res = await completeWithFallback(
      { registry: seeded(), resolveKey: async () => null, callChat: async (p) => ({ content: `ok from ${p.id}`, model: "m" }) },
      { messages: msgs },
    );
    expect(res.providerId).toBe("local-llama"); // local needs no key
    const r2 = seeded();
    r2.update("local-llama", { enabled: false });
    const res2 = await completeWithFallback(
      { registry: r2, resolveKey: async () => null, callChat: async (p) => ({ content: "ok", model: "m" }) },
      { messages: msgs },
    ).catch((e) => e);
    expect(res2).toBeInstanceOf(NoxilRouterError);
    expect((res2 as NoxilRouterError).code).toBe("all_failed");
    expect((res2 as NoxilRouterError).attempts?.every((a) => a.errorCode === "auth")).toBe(true);
  });

  it("throws no_capable_provider and all_failed correctly", async () => {
    await expect(completeWithFallback({ registry: registry(), resolveKey: async () => null }, { messages: msgs })).rejects.toMatchObject({ code: "no_capable_provider" });
    await expect(
      completeWithFallback(
        { registry: seeded(), resolveKey: async () => "k", callChat: async () => { throw new NoxilDriverError("timeout", "t/o"); } },
        { messages: msgs },
      ),
    ).rejects.toMatchObject({ code: "all_failed" });
    await expect(completeWithFallback({ registry: seeded(), resolveKey: async () => "k" }, { messages: [] })).rejects.toMatchObject({ code: "invalid_params" });
  });
});

describe("generateWithFallback", () => {
  it("video/audio are declared slots that report not_implemented per provider", async () => {
    const r = seeded();
    r.add({ id: "vid", driver: "openai-compatible", baseUrl: "https://api.openai.com", keyProvider: "openai", models: { video: ["sora-2"] }, costTier: 5 });
    await expect(generateWithFallback({ registry: r, resolveKey: async () => "k" }, { capability: "video", prompt: "a cat" })).rejects.toMatchObject({ code: "all_failed" });
  });
});
