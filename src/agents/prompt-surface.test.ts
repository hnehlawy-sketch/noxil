// @vitest-environment node
import { describe, expect, it } from "vitest";
import { buildNoxilToolFallbackText } from "./prompt-surface.js";

describe("buildNoxilToolFallbackText", () => {
  it("does not invent tool names when the structured list is unavailable", () => {
    const text = buildNoxilToolFallbackText({
      surface: "noxil_main",
    });

    expect(text).toContain("Use only exposed tools");
    expect(text).not.toMatch(/\b[a-z]+_[a-z_]+\b/);
  });
});
