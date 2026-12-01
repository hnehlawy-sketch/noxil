import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withTempDir } from "../test-utils/temp-dir.js";
import {
  isLegacyRollingLogFilePath,
  isSameRollingLogFileFamily,
  resolveConfiguredLogFilePath,
  resolveRollingLogFilePathForDate,
} from "./log-file-path.js";

const date = new Date(2026, 6, 22, 12, 0, 0);

describe("resolveConfiguredLogFilePath", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(date);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const resolveForProfile = (profile?: string) => {
    vi.stubEnv("NOXIL_PROFILE", profile);
    return resolveConfiguredLogFilePath();
  };

  it.each([
    [undefined, "noxil"],
    ["Default", "noxil"],
    ["dev", "noxil-dev"],
    ["QA_Profile", "noxil--1q-1a-0-1profile"],
  ])("uses the %s profile filename", async (profile, prefix) => {
    expect(path.basename(await resolveForProfile(profile))).toBe(`${prefix}-2026-07-22.log`);
  });

  it.each([
    ["qa-profile", "noxil-qa--profile-2026-07-22.log"],
    ["-1q-1a-0-1profile", undefined],
  ])("keeps QA_Profile distinct from %s", async (profile, expected) => {
    const other = await resolveForProfile(profile);
    expect(await resolveForProfile("QA_Profile")).not.toBe(other);
    if (expected) {
      expect(path.basename(other)).toBe(expected);
    }
  });

  it("bounds direct environment profiles that exceed the CLI length contract", async () => {
    const first = await resolveForProfile("A".repeat(80));
    const second = await resolveForProfile("B".repeat(80));

    expect(path.basename(first)).toMatch(/^noxil--3[a-f0-9]{64}-2026-07-22\.log$/u);
    expect(path.basename(first).length).toBeLessThanOrEqual(255);
    expect(first).not.toBe(second);
  });

  it("preserves an explicit logging.file override", async () => {
    vi.stubEnv("NOXIL_PROFILE", "dev");
    expect(
      await resolveConfiguredLogFilePath({ logging: { file: "/var/log/noxil/custom.log" } }),
    ).toBe("/var/log/noxil/custom.log");
  });

  it("isolates default logs with the state directory even without a named profile", async () => {
    await withTempDir("noxil-log-isolation-", async (root) => {
      vi.stubEnv("NOXIL_PROFILE", undefined);
      const files: string[] = [];
      for (const name of ["production", "test-harness"]) {
        const stateDir = path.join(root, name);
        vi.stubEnv("NOXIL_STATE_DIR", stateDir);
        const file = await resolveConfiguredLogFilePath();
        expect(file.startsWith(`${stateDir}${path.sep}`)).toBe(true);
        expect(await resolveConfiguredLogFilePath()).toBe(file);
        files.push(file);
      }
      expect(files[0]).not.toBe(files[1]);
    });
  });
});

it.each([
  ["noxil-dev-2026-07-22.log", "noxil-dev-2026-07-23.log"],
  ["noxil-YYYY-MM-DD.log", "noxil-2026-07-23.log"],
])("advances %s while preserving its family", (before, after) => {
  expect(
    resolveRollingLogFilePathForDate(`/tmp/noxil/${before}`, new Date(2026, 6, 23, 12)),
  ).toBe(`/tmp/noxil/${after}`);
});

it("keeps default and named profile fallback families separate", () => {
  expect(
    isSameRollingLogFileFamily("noxil-dev-2026-07-22.log", "noxil-dev-2026-07-21.log"),
  ).toBe(true);
  expect(isSameRollingLogFileFamily("noxil-dev-2026-07-22.log", "noxil-2026-07-22.log")).toBe(
    false,
  );
});

it("keeps legacy explicit dated paths rolling without broadening the override contract", () => {
  expect(isLegacyRollingLogFilePath("noxil-2026-07-22.log")).toBe(true);
  expect(isLegacyRollingLogFilePath("noxil-YYYY-MM-DD.log")).toBe(true);
  expect(isLegacyRollingLogFilePath("noxil-dev-2026-07-22.log")).toBe(false);
  expect(isLegacyRollingLogFilePath("noxil-configured.log")).toBe(false);
});
