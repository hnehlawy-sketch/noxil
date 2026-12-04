import { describe, expect, it } from "vitest";
import { buildSandboxStatus, normalizeSandboxConfig } from "./status.js";

describe("sandbox status", () => {
  it("defaults config to mode off", () => {
    expect(normalizeSandboxConfig(undefined)).toEqual({ mode: "off", backend: null, workspaceAccess: null });
    expect(normalizeSandboxConfig({ mode: "bogus", workspaceAccess: "x" }).mode).toBe("off");
  });
  it("unavailable without docker, with a specific hint", () => {
    const s = buildSandboxStatus({ mode: "all" }, { state: "not-installed" });
    expect(s.state).toBe("unavailable");
    expect(s.available).toBe(false);
    expect(s.hint).toMatch(/not installed/);
    expect(buildSandboxStatus({}, { state: "daemon-down" }).hint).toMatch(/not running/);
  });
  it("off when docker is ready but mode is off", () => {
    const s = buildSandboxStatus({}, { state: "ready", version: "27.0" });
    expect(s).toMatchObject({ available: true, state: "off" });
  });
  it("active when ready and mode is not off", () => {
    const s = buildSandboxStatus({ mode: "non-main", workspaceAccess: "ro" }, { state: "ready" });
    expect(s).toMatchObject({ available: true, state: "active", config: { mode: "non-main", workspaceAccess: "ro" } });
    expect(s.hint).toBeUndefined();
  });
  it("a custom backend counts as available without docker", () => {
    expect(buildSandboxStatus({ mode: "all", backend: "ssh" }, { state: "not-installed" }).state).toBe("active");
  });
});
