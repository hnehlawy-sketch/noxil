import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { eliteOrder, openEliteStore, parseEliteConfig, NoxilEliteError } from "./elite.js";
import { completeWithFallback } from "../router/router.js";
import { openProviderRegistry } from "../router/registry.js";

const c = (providerId: string, costTier: number) => ({ providerId, driver: "openai", model: "m", costTier, local: costTier === 0 });
const ids = (l: { providerId: string }[]) => l.map((x) => x.providerId);

describe("eliteOrder", () => {
  const list = [c("local", 0), c("cheap", 1), c("mid", 2), c("top", 3)];
  it("is a no-op when disabled", () => {
    expect(ids(eliteOrder(list, { enabled: false, priority: ["top"] }))).toEqual(["local", "cheap", "mid", "top"]);
  });
  it("goes strongest-first with no priority list", () => {
    expect(ids(eliteOrder(list, { enabled: true, priority: [] }))).toEqual(["top", "mid", "cheap", "local"]);
  });
  it("puts the user's priority first, then the rest strongest-first", () => {
    expect(ids(eliteOrder(list, { enabled: true, priority: ["cheap", "local"] }))).toEqual(["cheap", "local", "top", "mid"]);
  });
  it("ignores priority ids that are not candidates", () => {
    expect(ids(eliteOrder(list, { enabled: true, priority: ["ghost", "mid"] }))).toEqual(["mid", "top", "cheap", "local"]);
  });
});

describe("elite config", () => {
  it("validates params", () => {
    expect(parseEliteConfig({ enabled: true, priority: [" a ", "b"] })).toEqual({ enabled: true, priority: ["a", "b"] });
    expect(parseEliteConfig({ enabled: false })).toEqual({ enabled: false, priority: [] });
    expect(() => parseEliteConfig({})).toThrow(NoxilEliteError);
    expect(() => parseEliteConfig({ enabled: true, priority: ["a", "a"] })).toThrow(NoxilEliteError);
    expect(() => parseEliteConfig({ enabled: true, priority: [1] })).toThrow(NoxilEliteError);
  });
  it("persists and defaults to off", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-elite-"));
    expect(openEliteStore(dir).get()).toEqual({ enabled: false, priority: [] });
    openEliteStore(dir).set({ enabled: true, priority: ["x"] });
    expect(openEliteStore(dir).get()).toEqual({ enabled: true, priority: ["x"] });
  });
});

describe("router with elite order", () => {
  it("tries the priority provider first and falls back on error", async () => {
    const reg = openProviderRegistry(fs.mkdtempSync(path.join(os.tmpdir(), "noxil-elite-reg-")));
    reg.add({ id: "alpha", driver: "ollama", models: { text: ["alpha-m"] } });
    reg.add({ id: "beta", driver: "anthropic", keyProvider: "anthropic", models: { text: ["beta-m"] }, costTier: 3 });
    const tried: string[] = [];
    const callChat = async (p: { id: string }) => {
      tried.push(p.id);
      if (p.id === "beta") throw new Error("429 rate limit");
      return { text: "ok", model: "alpha-m" } as never;
    };
    const res = await completeWithFallback(
      { registry: reg, resolveKey: async () => "k", callChat: callChat as never, order: (cs) => eliteOrder(cs, { enabled: true, priority: [] }) },
      { messages: [{ role: "user", content: "hi" }] },
    );
    expect(tried).toEqual(["beta", "alpha"]);
    expect(res.providerId).toBe("alpha");
    expect(res.attempts.map((a) => a.ok)).toEqual([false, true]);
  });
});
