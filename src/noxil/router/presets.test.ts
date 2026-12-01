import { describe, expect, it } from "vitest";
import { getProviderPreset, NOXIL_PROVIDER_PRESETS } from "./presets.js";
import { NOXIL_PROVIDER_DRIVERS } from "./registry.js";

describe("provider presets", () => {
  it("covers ~30 providers with valid drivers, baseUrls and keyProvider ids", () => {
    expect(NOXIL_PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(30);
    const ids = NOXIL_PROVIDER_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const p of NOXIL_PROVIDER_PRESETS) {
      expect(NOXIL_PROVIDER_DRIVERS).toContain(p.driver);
      expect(p.keyProvider).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/);
      if (p.local) expect(p.baseUrl).toMatch(/^http:\/\/127\.0\.0\.1/);
      else expect(p.baseUrl).toMatch(/^https:\/\//);
      expect(p.capabilities.length).toBeGreaterThan(0);
    }
  });
  it("includes the market leaders and the locals", () => {
    for (const id of ["openai", "anthropic", "google", "xai", "mistral", "groq", "openrouter", "deepseek", "together", "fireworks", "cerebras", "higgsfield", "ollama", "lmstudio", "llamacpp"]) {
      expect(getProviderPreset(id), id).not.toBeNull();
    }
    expect(getProviderPreset("higgsfield")?.capabilities).toEqual(["image", "video"]);
    expect(getProviderPreset("google")?.driver).toBe("gemini");
    expect(getProviderPreset("nope")).toBeNull();
  });
});
