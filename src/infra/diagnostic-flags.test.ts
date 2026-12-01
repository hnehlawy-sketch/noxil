// Covers diagnostic flag matching and normalization.
import { describe, expect, it } from "vitest";
import type { NoxilConfig } from "../config/config.js";
import { isDiagnosticFlagEnabled } from "./diagnostic-flags.js";

describe("isDiagnosticFlagEnabled", () => {
  it("treats blank env values as no extra flags", () => {
    const cfg = {
      diagnostics: { flags: ["telegram.http"] },
    } as NoxilConfig;

    expect(
      isDiagnosticFlagEnabled("telegram.http", cfg, {
        NOXIL_DIAGNOSTICS: "   ",
      } as NodeJS.ProcessEnv),
    ).toBe(true);
  });

  it("treats false-like env values as disable overrides", () => {
    const cfg = {
      diagnostics: { flags: ["telegram.http"] },
    } as NoxilConfig;

    for (const raw of ["0", "false", "off", "none"]) {
      expect(
        isDiagnosticFlagEnabled("telegram.http", cfg, {
          NOXIL_DIAGNOSTICS: raw,
        } as NodeJS.ProcessEnv),
      ).toBe(false);
    }
  });
});

describe("diagnostic flag patterns", () => {
  it("matches exact, namespace, prefix, and wildcard rules", () => {
    for (const [flag, pattern] of [
      ["telegram.http", "telegram.http"],
      ["cache", "cache.*"],
      ["cache.hit", "cache.*"],
      ["tool.exec.fast", "tool.exec*"],
      ["anything", "all"],
      ["anything", "*"],
    ] as const) {
      expect(isDiagnosticFlagEnabled(flag, undefined, { NOXIL_DIAGNOSTICS: pattern })).toBe(
        true,
      );
    }
  });

  it("rejects blank and non-matching flags", () => {
    expect(isDiagnosticFlagEnabled("   ", undefined, { NOXIL_DIAGNOSTICS: "*" })).toBe(false);
    expect(
      isDiagnosticFlagEnabled("cache.hit", undefined, {
        NOXIL_DIAGNOSTICS: "cache.miss,tool.*",
      }),
    ).toBe(false);
  });
});
