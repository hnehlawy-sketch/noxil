import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { estimateCost, findPrice, NOXIL_DEFAULT_PRICES } from "./pricing.js";
import { openUsageStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-usage-test-"));

describe("pricing", () => {
  it("longest prefix wins; unknown model returns null", () => {
    expect(findPrice(NOXIL_DEFAULT_PRICES, "openai", "gpt-4o-mini-2024-07-18")?.modelPrefix).toBe("gpt-4o-mini");
    expect(findPrice(NOXIL_DEFAULT_PRICES, "openai", "o3-unknown")).toBeNull();
    expect(estimateCost(findPrice(NOXIL_DEFAULT_PRICES, "openai", "gpt-4o-mini")!, 1e6, 1e6)).toBeCloseTo(0.75);
  });
});

describe("usage store", () => {
  it("aggregates per provider+model with priced estimates", () => {
    const s = openUsageStore(tmp());
    s.record("u1", { providerId: "openai", model: "gpt-4o-mini", inputTokens: 1000, outputTokens: 500 });
    s.record("u1", { providerId: "openai", model: "gpt-4o-mini", inputTokens: 1000, outputTokens: 500 });
    const c = s.counters("u1")[0]!;
    expect(c.requests).toBe(2);
    expect(c.costUsd).toBeCloseTo(2 * (1000 * 0.15 + 500 * 0.6) / 1e6, 12);
  });
  it("local is free; unknown price counts unpriced; override wins", () => {
    const s = openUsageStore(tmp());
    s.record("u1", { providerId: "ollama", model: "m", inputTokens: 100, outputTokens: 100, local: true });
    s.record("u1", { providerId: "openrouter", model: "new-model", inputTokens: 100, outputTokens: 100 });
    expect(s.counters("u1")[0]!.costUsd).toBeNull();
    expect(s.counters("u1")[1]!.unpricedRequests).toBe(1);
    s.setPrice("u1", { providerId: "openrouter", modelPrefix: "new-model", inputPer1M: 1, outputPer1M: 1 });
    expect(s.estimate("u1", { providerId: "openrouter", model: "new-model", inputTokens: 1e6, outputTokens: 1e6 }).costUsd).toBe(2);
  });
  it("reset keeps overrides; scopes isolated; persists", () => {
    const dir = tmp();
    const s = openUsageStore(dir);
    s.setPrice("u1", { providerId: "x", modelPrefix: "y", inputPer1M: 1, outputPer1M: 1 });
    s.record("u1", { providerId: "x", model: "y", inputTokens: 10, outputTokens: 10 });
    expect(s.counters("u2")).toEqual([]);
    expect(openUsageStore(dir).counters("u1").length).toBe(1);
    expect(s.reset("u1")).toBe(1);
    expect(s.prices("u1").overrides.length).toBe(1);
  });
});
