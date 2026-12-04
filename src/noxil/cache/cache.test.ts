import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cacheKey, cacheLimitsFromEnv, openCacheStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-cache-test-"));
const entry = (key: string, content = "answer") => ({ key, content, providerId: "p1", model: "m1" });

describe("cacheKey", () => {
  it("is stable for equal input and differs on candidates/request", () => {
    const a = cacheKey({ capability: "text", candidates: ["p:m"], request: { messages: [{ role: "user", content: "hi" }] } });
    expect(a).toBe(cacheKey({ capability: "text", candidates: ["p:m"], request: { messages: [{ role: "user", content: "hi" }] } }));
    expect(a).not.toBe(cacheKey({ capability: "text", candidates: ["p:m2"], request: { messages: [{ role: "user", content: "hi" }] } }));
    expect(a).not.toBe(cacheKey({ capability: "text", candidates: ["p:m"], request: { messages: [{ role: "user", content: "yo" }] } }));
  });
});

describe("cache store", () => {
  it("set/get roundtrip with hit counting", () => {
    const s = openCacheStore(tmp());
    s.set("u1", entry("k1"));
    expect(s.get("u1", "k1")?.content).toBe("answer");
    expect(s.get("u1", "k1")?.hits).toBe(2);
    expect(s.get("u1", "nope")).toBeNull();
    expect(s.stats("u1")).toMatchObject({ entries: 1, totalHits: 2 });
  });
  it("scope isolation", () => {
    const s = openCacheStore(tmp());
    s.set("u1", entry("k1"));
    expect(s.get("u2", "k1")).toBeNull();
  });
  it("TTL expiry drops entries lazily", async () => {
    const { createHash } = await import("node:crypto");
    const dir = tmp();
    const s = openCacheStore(dir, { maxEntries: 10, ttlSeconds: 60, maxResponseChars: 1000 });
    s.set("u1", entry("k1"));
    // backdate createdAt beyond the TTL by editing the persisted file
    const f = path.join(dir, `${createHash("sha256").update("u1").digest("hex").slice(0, 24)}.json`);
    const data = JSON.parse(fs.readFileSync(f, "utf8")) as { entries: { createdAt: string }[] };
    data.entries[0]!.createdAt = new Date(Date.now() - 120_000).toISOString();
    fs.writeFileSync(f, JSON.stringify(data));
    expect(s.get("u1", "k1")).toBeNull();
    expect(s.stats("u1").entries).toBe(0);
  });
  it("LRU tie-break: same-millisecond entries evict in least-recently-used order", () => {
    // Frozen clock: every set/get shares one millisecond, so recency must come from order, not time.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    try {
      const s = openCacheStore(tmp(), { maxEntries: 2, ttlSeconds: 3600, maxResponseChars: 1000 });
      s.set("u1", entry("a"));
      s.set("u1", entry("b"));
      expect(s.get("u1", "a")).not.toBeNull(); // a is now most recent
      s.set("u1", entry("c")); // must evict b
      expect(s.get("u1", "b")).toBeNull();
      expect(s.get("u1", "a")).not.toBeNull();
      expect(s.get("u1", "c")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it("LRU evicts least recently used beyond maxEntries", () => {
    const s = openCacheStore(tmp(), { maxEntries: 3, ttlSeconds: 3600, maxResponseChars: 1000 });
    s.set("u1", entry("k1"));
    s.set("u1", entry("k2"));
    s.set("u1", entry("k3"));
    expect(s.get("u1", "k1")).not.toBeNull(); // k1 now most recent
    s.set("u1", entry("k4")); // evicts k2
    expect(s.get("u1", "k2")).toBeNull();
    expect(s.get("u1", "k1")).not.toBeNull();
    expect(s.stats("u1").entries).toBe(3);
  });
  it("oversized responses are never stored", () => {
    const s = openCacheStore(tmp(), { maxEntries: 10, ttlSeconds: 3600, maxResponseChars: 10 });
    s.set("u1", entry("k1", "x".repeat(11)));
    expect(s.get("u1", "k1")).toBeNull();
  });
  it("clear removes scope entries and reports count", () => {
    const s = openCacheStore(tmp());
    s.set("u1", entry("k1"));
    s.set("u1", entry("k2"));
    expect(s.clear("u1")).toBe(2);
    expect(s.stats("u1").entries).toBe(0);
  });
  it("persists across opens", () => {
    const dir = tmp();
    openCacheStore(dir).set("u1", entry("k1"));
    expect(openCacheStore(dir).get("u1", "k1")?.content).toBe("answer");
  });
  it("env limits parse with fallback", () => {
    expect(cacheLimitsFromEnv({} as NodeJS.ProcessEnv).maxEntries).toBe(1000);
    expect(cacheLimitsFromEnv({ NOXIL_CACHE_LIMITS: '{"maxEntries":5}' } as NodeJS.ProcessEnv).maxEntries).toBe(5);
    expect(cacheLimitsFromEnv({ NOXIL_CACHE_LIMITS: "garbage" } as NodeJS.ProcessEnv).ttlSeconds).toBe(86400);
  });
});
