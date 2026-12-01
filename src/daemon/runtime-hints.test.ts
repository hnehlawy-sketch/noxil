// Daemon runtime hint tests cover platform-specific daemon guidance.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildPlatformRuntimeLogHints, buildPlatformServiceStartHints } from "./runtime-hints.js";

afterEach(() => vi.unstubAllGlobals());

describe("buildPlatformRuntimeLogHints", () => {
  it("renders launchd log hints on darwin", () => {
    expect(
      buildPlatformRuntimeLogHints({
        platform: "darwin",
        env: {
          HOME: "/Users/test",
          NOXIL_STATE_DIR: "/tmp/noxil-state",
          NOXIL_LOG_PREFIX: "gateway",
        },
        systemdServiceName: "noxil-gateway",
        windowsTaskName: "Noxil Gateway",
      }),
    ).toEqual([
      "Launchd stdout and stderr (if installed): /Users/test/Library/Logs/noxil/gateway.log",
      "Restart attempts: /tmp/noxil-state/logs/gateway-restart.log",
    ]);
  });

  it("renders systemd and windows hints by platform", () => {
    expect(
      buildPlatformRuntimeLogHints({
        platform: "linux",
        env: {
          NOXIL_STATE_DIR: "/tmp/noxil-state",
        },
        systemdServiceName: "noxil-gateway",
        windowsTaskName: "Noxil Gateway",
      }),
    ).toEqual([
      "Logs: journalctl --user -u noxil-gateway.service -n 200 --no-pager",
      "Restart attempts: /tmp/noxil-state/logs/gateway-restart.log",
    ]);
    expect(
      buildPlatformRuntimeLogHints({
        platform: "win32",
        env: {
          NOXIL_STATE_DIR: "/tmp/noxil-state",
        },
        systemdServiceName: "noxil-gateway",
        windowsTaskName: "Noxil Gateway",
      }),
    ).toEqual([
      'Logs: schtasks /Query /TN "Noxil Gateway" /V /FO LIST',
      "Restart attempts: /tmp/noxil-state/logs/gateway-restart.log",
    ]);
  });
});

describe("buildPlatformServiceStartHints", () => {
  it("builds platform-specific service start hints", () => {
    vi.stubGlobal("process", { ...process, platform: "darwin" });
    expect(
      buildPlatformServiceStartHints({
        installHint: "noxil gateway install",
        startCommand: "noxil gateway",
        launchAgentPlistPath: "~/Library/LaunchAgents/com.noxil.gateway.plist",
        systemdServiceName: "noxil-gateway",
        windowsTaskName: "Noxil Gateway",
      }),
    ).toEqual([
      "noxil gateway install",
      "noxil gateway",
      "launchctl bootstrap gui/$UID ~/Library/LaunchAgents/com.noxil.gateway.plist",
    ]);
    vi.stubGlobal("process", { ...process, platform: "linux" });
    expect(
      buildPlatformServiceStartHints({
        installHint: "noxil gateway install",
        startCommand: "noxil gateway",
        launchAgentPlistPath: "~/Library/LaunchAgents/com.noxil.gateway.plist",
        systemdServiceName: "noxil-gateway",
        windowsTaskName: "Noxil Gateway",
      }),
    ).toEqual([
      "noxil gateway install",
      "noxil gateway",
      "systemctl --user start noxil-gateway.service",
    ]);
  });
});
