import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertGatewayServiceMutationAllowed,
  formatExternalSupervisorUpdateRequired,
  isGatewayExternallySupervised,
  NON_DEFAULT_INSTALL_SERVICE_SKIP_REASON,
} from "./gateway-supervision.js";

const profileEnv = () => {
  const HOME = os.userInfo().homedir;
  const NOXIL_STATE_DIR = path.join(HOME, ".noxil-work");
  return {
    HOME,
    NOXIL_PROFILE: "work",
    NOXIL_STATE_DIR,
    NOXIL_CONFIG_PATH: path.join(NOXIL_STATE_DIR, "noxil.json"),
  };
};
const mutate = (env: NodeJS.ProcessEnv) => () =>
  assertGatewayServiceMutationAllowed("restart the gateway", env);
afterEach(() => vi.restoreAllMocks());

describe("gateway supervision", () => {
  it("defaults to automatic supervision", () => {
    expect(isGatewayExternallySupervised({})).toBe(false);
  });

  it("blocks native service mutation with actionable guidance", () => {
    expect(mutate({ NOXIL_SUPERVISOR_MODE: "external" })).toThrow(
      "Noxil gateway lifecycle is managed by an external supervisor " +
        "(NOXIL_SUPERVISOR_MODE=external). Use that supervisor to restart the gateway.",
    );
  });

  it("blocks native service mutation for non-default install identity", () => {
    expect(
      mutate({ HOME: "/home/operator", NOXIL_CONFIG_PATH: "/tmp/copied-noxil.json" }),
    ).toThrow(
      `${NON_DEFAULT_INSTALL_SERVICE_SKIP_REASON}. Rerun with HOME set to the OS account home, NOXIL_HOME either unset or pointing at that same home, and NOXIL_STATE_DIR and NOXIL_CONFIG_PATH either unset or pointing at the canonical paths for that account home and profile to restart the gateway.`,
    );
  });

  it("allows native service mutation for a named profile's canonical state dir", () => {
    expect(mutate(profileEnv())).not.toThrow();
  });

  it.each([
    ["darwin", "macOS", "NOXIL_LAUNCHD_LABEL", "ai.noxil.gateway"],
    ["linux", "Linux", "NOXIL_SYSTEMD_UNIT", "noxil-gateway.service"],
    ["win32", "Windows", "NOXIL_WINDOWS_TASK_NAME", "Noxil Gateway"],
  ] as const)(
    "rejects named-profile service overrides on %s",
    (platform, platformName, envKey, value) => {
      vi.spyOn(process, "platform", "get").mockReturnValue(platform);
      expect(mutate({ ...profileEnv(), [envKey]: value })).toThrow(
        `named profiles cannot override ${envKey} for ${platformName} service management`,
      );
    },
  );

  it("rejects macOS profile names that collide with reserved LaunchAgent identities", () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("darwin");
    expect(mutate({ NOXIL_PROFILE: "gateway" })).toThrow(
      'macOS profile "gateway" conflicts with a reserved LaunchAgent identity',
    );
  });

  it.each([
    { platform: "darwin" as const, platformName: "macOS" },
    { platform: "win32" as const, platformName: "Windows" },
  ])(
    "rejects case-distinct native service identities on $platformName",
    ({ platform, platformName }) => {
      vi.spyOn(process, "platform", "get").mockReturnValue(platform);
      expect(mutate({ NOXIL_PROFILE: "Main" })).toThrow(
        `${platformName} profile "Main" is not lowercase-safe for case-insensitive state and native-service paths`,
      );
    },
  );

  it("explains why self-update must be delegated", () => {
    expect(formatExternalSupervisorUpdateRequired()).toContain(
      "stop the gateway, update and finalize the runtime, then restart it safely",
    );
  });
});
