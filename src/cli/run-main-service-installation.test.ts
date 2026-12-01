import "../test-utils/prepare-compiled-subprocesses.js";
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { buildLaunchAgentPlist } from "../daemon/launchd-plist.js";
import { decodeLaunchAgentPlistFixture } from "../daemon/launchd-plist.test-support.js";
import { resolveLaunchAgentPlistPath } from "../daemon/launchd-service-files.js";
import { buildTaskScript } from "../daemon/schtasks-layout.js";
import { withGatewayServiceInstallation } from "../infra/gateway-service-installation-context.js";
import * as noxilRoot from "../infra/noxil-root.js";
import { resolveRuntimeWorkerArgv, resolveRuntimeWorkerUrl } from "../infra/runtime-worker-url.js";
import * as exec from "../process/exec.js";
import { assertGatewayServiceSchemaMigrationAllowed } from "../state/noxil-state-service-installation.js";
import { resolveTestNodeExecPath } from "../test-utils/node-process.js";
import { withMockedPlatform } from "../test-utils/vitest-spies.js";
import { cliServiceInspectionImportEntrypoint } from "./cli-entrypoint.test-support.js";
import { formatCliProcessFailure, runCliProcessChild } from "./cli-process-child.test-helpers.js";
import { inspectCliGatewayServiceInstallation } from "./run-main-service-installation.js";

const dirs = useAutoCleanupTempDirTracker(afterEach);
const inspectionEntry = resolveRuntimeWorkerUrl(cliServiceInspectionImportEntrypoint);

it("inspects a service without loading service mutation or database ownership", async () => {
  const root = dirs.make("service-inspection-import-");
  const nodeExecutable = resolveTestNodeExecPath();
  const result = await runCliProcessChild({
    nodeExecutable,
    nodeArgs: [
      ...resolveRuntimeWorkerArgv(inspectionEntry, nodeExecutable).slice(0, -1),
      "--input-type=module",
      "--eval",
      `
        import assert from "node:assert/strict";
        import { registerHooks } from "node:module";
        let loadedOwner = false;
        const hooks = registerHooks({ load(url, context, next) {
          if (/\\/(?:daemon\\/service|state\\/noxil-state-db)\\.(?:ts|js)(?:[?#].*)?$/.test(url)) loadedOwner = true;
          return next(url, context);
        }});
        const { inspectCliGatewayServiceInstallation } = await import(${JSON.stringify(inspectionEntry.href)});
        Object.defineProperty(process, "platform", { value: "aix" });
        assert.equal(await inspectCliGatewayServiceInstallation({ HOME: ${JSON.stringify(root)} }), undefined);
        assert.equal(loadedOwner, false, "read-only inspection loaded a mutation owner");
        hooks.deregister();
      `,
    ],
    env: { PATH: process.env.PATH, HOME: root, NOXIL_STATE_DIR: root },
  });
  expect(
    result,
    formatCliProcessFailure({ reason: "service inspection imports", ...result }),
  ).toMatchObject({
    code: 0,
    signal: null,
  });
});

const nativePlutil = process.platform === "darwin";
afterEach(() => vi.restoreAllMocks());
beforeEach(() => {
  if (!nativePlutil) {
    // Only macOS supplies plutil; retain the real service file and identity owners.
    vi.spyOn(exec, "runExec").mockImplementation(async (file, args, options) => {
      if (file !== "/usr/bin/plutil" || typeof options !== "object" || !options.input) {
        throw new Error(`Unexpected native command: ${file}`);
      }
      return decodeLaunchAgentPlistFixture(options.input, args[1]);
    });
  }
});

it("skips the CLI package when service inspection cannot identify an installation", async () => {
  await withMockedPlatform("darwin", async () => {
    const home = dirs.make("service-without-package-");
    const env = { HOME: home, NOXIL_LAUNCHD_LABEL: "ai.noxil.test" };
    const cliRoot = await noxilRoot.resolveNoxilPackageRoot({ moduleUrl: import.meta.url });
    expect(cliRoot).toBeTruthy();
    const lookup = vi.spyOn(noxilRoot, "resolveNoxilPackageRoot");
    const realpath = vi.spyOn(fs, "realpath");

    await expect(inspectCliGatewayServiceInstallation(env)).resolves.toBeUndefined();
    const plist = resolveLaunchAgentPlistPath(env);
    await fs.mkdir(path.dirname(plist), { recursive: true });
    await fs.writeFile(
      plist,
      buildLaunchAgentPlist({
        label: env.NOXIL_LAUNCHD_LABEL,
        programArguments: ["node", "relative-entry.mjs", "gateway"],
        stdoutPath: path.join(home, "stdout.log"),
        stderrPath: path.join(home, "stderr.log"),
      }),
    );
    await expect(inspectCliGatewayServiceInstallation(env)).resolves.toBeUndefined();
    expect(realpath).toHaveBeenCalledWith(plist);
    expect(realpath).not.toHaveBeenCalledWith(cliRoot);
    expect(lookup).not.toHaveBeenCalled();
  });
});

it.each(["default", "home", "profile", "state", "argv", "windows", "windows-lowercase"] as const)(
  "uses installed service %s state instead of the inspecting CLI's selectors",
  async (selector) => {
    const windows = selector === "windows" || selector === "windows-lowercase";
    await withMockedPlatform(windows ? "win32" : "darwin", async () => {
      const home = dirs.make("service-installation-");
      const callerState = path.join(home, selector === "argv" ? ".noxil-service" : "lab-state");
      const env = {
        HOME: home,
        NOXIL_HOME: path.join(home, "lab-home"),
        NOXIL_STATE_DIR: callerState,
        NOXIL_PROFILE: "lab",
        NOXIL_LAUNCHD_LABEL: "ai.noxil.scope-test",
        NOXIL_TASK_SCRIPT: path.join(home, "gateway.cmd"),
      };
      const root = path.join(home, "older-package");
      const entry = path.join(root, "noxil.mjs");
      await fs.mkdir(root);
      await fs.writeFile(
        path.join(root, "package.json"),
        '{"name":"noxil","version":"2026.7.1"}',
      );
      await fs.writeFile(entry, "");
      const serviceHome = path.join(home, "service-home");
      const environment = {
        HOME: home,
        ...(selector === "home" ? { NOXIL_HOME: serviceHome } : {}),
        ...(selector === "profile" ? { NOXIL_PROFILE: "service" } : {}),
        ...(selector === "state" || selector === "windows"
          ? { NOXIL_STATE_DIR: callerState }
          : {}),
        ...(selector === "windows-lowercase" ? { noxil_state_dir: callerState } : {}),
      };
      const service = {
        programArguments: [
          process.execPath,
          entry,
          ...(selector === "argv" ? ["--profile=service"] : []),
          "gateway",
        ],
        environment,
      };
      if (windows) {
        await fs.writeFile(env.NOXIL_TASK_SCRIPT, buildTaskScript(service));
      } else {
        const plist = resolveLaunchAgentPlistPath(env);
        await fs.mkdir(path.dirname(plist), { recursive: true });
        await fs.writeFile(
          plist,
          buildLaunchAgentPlist({
            ...service,
            label: env.NOXIL_LAUNCHD_LABEL,
            stdoutPath: path.join(home, "stdout.log"),
            stderrPath: path.join(home, "stderr.log"),
          }),
        );
      }
      const stateDir =
        selector === "state" || windows
          ? callerState
          : selector === "home"
            ? path.join(serviceHome, ".noxil")
            : path.join(
                home,
                selector === "profile" || selector === "argv" ? ".noxil-service" : ".noxil",
              );
      const installation = await inspectCliGatewayServiceInstallation(env);
      expect(installation).toMatchObject({
        root,
        version: "2026.7.1",
        databasePath: path.join(stateDir, "state", "noxil.sqlite"),
      });
      withGatewayServiceInstallation({ installation }, () => {
        const migrate = () =>
          assertGatewayServiceSchemaMigrationAllowed(
            path.join(callerState, "state", "noxil.sqlite"),
            1,
            2,
          );
        if (selector === "state" || selector === "argv" || windows) {
          expect(migrate).toThrow("Refusing a forward database schema migration");
        } else {
          expect(migrate).not.toThrow();
        }
      });
    });
  },
);
