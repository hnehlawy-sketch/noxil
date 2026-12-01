import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";

const mocks = vi.hoisted(() => ({
  callGateway: vi.fn(),
  probeGateway: vi.fn(),
  readServiceCommand: vi.fn(),
}));

vi.mock("../gateway/call.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../gateway/call.js")>()),
  callGateway: mocks.callGateway,
}));
vi.mock("../gateway/probe.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../gateway/probe.js")>()),
  probeGateway: mocks.probeGateway,
}));
// mock-isolation: Compare fixture service commands without inspecting the host service manager.
vi.mock("../daemon/service.js", () => ({
  resolveGatewayService: () => ({ readCommand: mocks.readServiceCommand }),
}));
import { GatewayCredentialsRequiredError } from "../gateway/call.js";
import { AsyncWorkScope } from "../shared/async-work-scope.js";
import { checkCliGatewayStateDir, compareCliGatewayStateDirs } from "./state-dir-gateway-check.js";
describe("state-dir-gateway-check", () => {
  const tempDirs = useAutoCleanupTempDirTracker(afterEach);
  let root: string;
  const check = (config: Parameters<typeof checkCliGatewayStateDir>[0]["config"] = {}) =>
    checkCliGatewayStateDir({ command: "noxil configure", config });
  const serviceEnv = (environment: NodeJS.ProcessEnv) =>
    mocks.readServiceCommand.mockResolvedValue({ environment });
  beforeEach(async () => {
    root = tempDirs.make("noxil-state-dir-check-");
    vi.stubEnv("NOXIL_STATE_DIR", root);
    vi.stubEnv("NOXIL_CONFIG_PATH", path.join(root, "noxil.json"));
    mocks.callGateway.mockReset().mockRejectedValue(new Error("ECONNREFUSED"));
    mocks.probeGateway.mockReset().mockResolvedValue({ ok: false });
    mocks.readServiceCommand.mockReset().mockResolvedValue(null);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("uses canonical path identity for a missing config below a symlink", async () => {
    const stateLink = path.join(root, "gateway-link");
    await fs.symlink(root, stateLink);

    expect(
      compareCliGatewayStateDirs({
        cliStateDir: stateLink,
        cliConfigPath: path.join(stateLink, "noxil.json"),
        gatewayStateDir: root,
        source: "live Gateway",
        mode: "refuse",
      }),
    ).toEqual({ kind: "allow" });
  });

  it.skipIf(process.platform !== "win32")(
    "treats state and config paths that differ only by case as the same directory",
    () => {
      const lowerStateDir = path.join(root, ".noxil");
      const upperStateDir = path.join(root, ".NOXIL");
      expect(
        compareCliGatewayStateDirs({
          cliStateDir: lowerStateDir,
          cliConfigPath: path.join(lowerStateDir, "noxil.json"),
          gatewayStateDir: upperStateDir,
          gatewayConfigPath: path.join(upperStateDir, "noxil.json"),
          source: "installed Gateway service",
          mode: "refuse",
        }),
      ).toEqual({ kind: "allow" });
    },
  );

  it("refuses an offline home mismatch using the recorded service environment", async () => {
    const canonicalRoot = await fs.realpath(root);
    const serviceHome = path.join(canonicalRoot, "service-home");
    const cliHome = path.join(canonicalRoot, "cli-home");
    const serviceRuntimeHome = path.join(serviceHome, "runtime");
    vi.stubEnv("HOME", serviceHome);
    vi.stubEnv("NOXIL_HOME", cliHome);
    vi.stubEnv("NOXIL_STATE_DIR", undefined);
    vi.stubEnv("NOXIL_CONFIG_PATH", undefined);
    serviceEnv({ HOME: serviceHome, NOXIL_HOME: serviceRuntimeHome });

    await expect(check()).resolves.toMatchObject({
      kind: "refuse",
      message: expect.stringContaining(path.join(serviceRuntimeHome, ".noxil")),
    });
    const inspectedEnv = mocks.readServiceCommand.mock.calls[0]?.[0];
    expect(inspectedEnv).not.toHaveProperty("NOXIL_HOME");
    expect(mocks.readServiceCommand.mock.calls[0]?.[1]).toMatchObject({ requireEffective: true });
  });

  const selectorKey =
    process.platform === "darwin"
      ? "NOXIL_LAUNCHD_LABEL"
      : process.platform === "win32"
        ? "NOXIL_WINDOWS_TASK_NAME"
        : "NOXIL_SYSTEMD_UNIT";

  it.each([
    ["names an inherited selector for another service", "production-gateway", true],
    ["keeps the uninstall advice for this profile's own service", undefined, false],
  ] as const)("%s", async (_name, selector, named) => {
    const canonicalRoot = await fs.realpath(root);
    vi.stubEnv("NOXIL_PROFILE", "beta");
    vi.stubEnv("NOXIL_STATE_DIR", path.join(canonicalRoot, "beta"));
    vi.stubEnv("NOXIL_CONFIG_PATH", path.join(canonicalRoot, "beta", "noxil.json"));
    const {
      resolveGatewayLaunchAgentLabel,
      resolveGatewaySystemdServiceName,
      resolveGatewayWindowsTaskName,
    } = await import("../daemon/constants.js");
    const ownService =
      process.platform === "darwin"
        ? resolveGatewayLaunchAgentLabel("beta")
        : process.platform === "win32"
          ? // Root prefixes and casing name the same task.
            `\\${resolveGatewayWindowsTaskName("beta").toUpperCase()}`
          : resolveGatewaySystemdServiceName("beta");
    vi.stubEnv(selectorKey, selector ?? ownService);
    serviceEnv({ NOXIL_STATE_DIR: path.join(canonicalRoot, "production") });

    const outcome = await check();

    expect(outcome.kind).toBe("refuse");
    const message = outcome.kind === "refuse" ? outcome.message : "";
    expect(message).toContain("Fix: run NOXIL_STATE_DIR=");
    expect(message).toContain("uninstall or reconfigure");
    if (named) {
      expect(message).toContain(
        `This shell selects that service with ${selectorKey}=production-gateway`,
      );
      expect(message).toContain(`remove ${selectorKey} from this shell's environment`);
    } else {
      expect(message).not.toContain("This shell selects");
    }
  });

  it.each(["status", "probe"])("rejects an interrupted %s read", async (stage) => {
    const work = new AsyncWorkScope();
    mocks.callGateway.mockRejectedValue(
      new GatewayCredentialsRequiredError({ method: "status", configPath: "noxil.json" }),
    );
    const read = stage === "status" ? mocks.callGateway : mocks.probeGateway;
    read.mockImplementation(async (options: { signal?: AbortSignal }) => {
      expect(options.signal).toBe(work.signal);
      work.beginClose();
      return { ok: false, error: "aborted" };
    });
    await expect(work.run(() => check())).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.readServiceCommand).toHaveBeenCalledTimes(stage === "probe" ? 1 : 0);
    expect(mocks.probeGateway).toHaveBeenCalledTimes(stage === "probe" ? 1 : 0);
  });

  it("allows an offline command and does not probe an ordinary transport failure", async () => {
    await expect(check()).resolves.toEqual({ kind: "allow" });
    expect(mocks.probeGateway).not.toHaveBeenCalled();
  });

  it.runIf(process.platform === "linux")(
    "does not suggest clearing a selector for this profile's legacy systemd unit",
    async () => {
      const canonicalRoot = await fs.realpath(root);
      vi.stubEnv("NOXIL_PROFILE", "beta");
      vi.stubEnv("NOXIL_STATE_DIR", path.join(canonicalRoot, "beta"));
      vi.stubEnv("NOXIL_CONFIG_PATH", path.join(canonicalRoot, "beta", "noxil.json"));
      vi.stubEnv("NOXIL_SYSTEMD_UNIT", "noxil-beta.service");
      serviceEnv({ NOXIL_STATE_DIR: path.join(canonicalRoot, "legacy") });

      const outcome = await check();

      expect(outcome.kind).toBe("refuse");
      expect(outcome.kind === "refuse" ? outcome.message : "").not.toContain("This shell selects");
    },
  );

  it.each(["error", "missing home"])(
    "warns without inferring paths or exposing %s",
    async (failure) => {
      if (failure === "error") {
        mocks.readServiceCommand.mockRejectedValue(new Error("private-service-inspection-canary"));
      } else {
        serviceEnv({ PATH: "/synthetic/bin" });
      }
      const result = await check();
      expect(result).toMatchObject({
        kind: "warn",
        message: expect.stringContaining("could not be verified"),
      });
      expect(JSON.stringify(result)).not.toContain("private-service-inspection-canary");
    },
  );

  it("redacts credentials in remote target warnings", async () => {
    const url =
      "wss://private-url-user:private-url-password@gateway.example?token=private-url-token";
    const result = await check({ gateway: { mode: "remote", remote: { url } } });
    expect(result.kind).toBe("warn");
    expect(JSON.stringify(result)).not.toContain("private-url-");
    expect(mocks.callGateway).not.toHaveBeenCalled();
    expect(mocks.readServiceCommand).not.toHaveBeenCalled();
  });
});
