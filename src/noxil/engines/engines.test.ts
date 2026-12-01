import { describe, expect, it } from "vitest";
import { probeHardware } from "./probe.js";
import { NoxilEngineError, settingsToArgs, validateLlamaCppSettings } from "./settings.js";

describe("llama.cpp settings", () => {
  it("accepts the full parameter set and renders CLI args", () => {
    const s = validateLlamaCppSettings({ contextSize: 8192, threads: 8, gpuLayers: 33, temperature: 0.7, topP: 0.9, topK: 40, minP: 0.05, repeatPenalty: 1.1, mirostat: 2, seed: -1, flashAttention: true, cacheTypeK: "q8_0" });
    expect(s.mirostat).toBe(2);
    expect(settingsToArgs({ contextSize: 8192, gpuLayers: 33, temperature: 0.7, flashAttention: true, ctxShift: false }))
      .toEqual(["-c", "8192", "-ngl", "33", "--temp", "0.7", "-fa", "--no-context-shift"]);
    expect(settingsToArgs({})).toEqual([]);
  });
  it("rejects unknown keys and out-of-range values", () => {
    for (const bad of [{ contextSize: 0 }, { temperature: 9 }, { mirostat: 3 }, { bogus: 1 }, { threads: 1.5 }, { flashAttention: "yes" }]) {
      expect(() => validateLlamaCppSettings(bad)).toThrow(NoxilEngineError);
    }
  });
});

describe("hardware probe", () => {
  it("returns cpu/ram and always offers the cpu backend", async () => {
    const hw = await probeHardware();
    expect(hw.cpu.cores).toBeGreaterThan(0);
    expect(hw.ramBytes).toBeGreaterThan(0);
    expect(hw.backends[hw.backends.length - 1]).toBe("cpu");
    expect(Array.isArray(hw.gpus)).toBe(true);
  });
});
