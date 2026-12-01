import { expect, it } from "vitest";
import { detectGatewayRespawnSupervisor, detectRespawnSupervisor } from "./supervisor-markers.js";

const service = { NOXIL_SERVICE_MARKER: " noxil ", NOXIL_SERVICE_KIND: " gateway " };
const worker = { ...service, NOXIL_SERVICE_KIND: "worker" };
const foreign = { ...service, NOXIL_SERVICE_MARKER: "other" };
const macApp = { XPC_SERVICE_NAME: "ai.noxil.mac" };
type Case = [
  NodeJS.Platform,
  NodeJS.ProcessEnv,
  ReturnType<typeof detectRespawnSupervisor>,
  boolean?,
];

it.each<Case>([
  ["darwin", { NOXIL_LAUNCHD_LABEL: " ai.noxil.gateway " }, "launchd"],
  ["darwin", { NOXIL_LAUNCHD_LABEL: "   " }, null],
  ["darwin", { LAUNCH_JOB_LABEL: "ai.noxil.gateway" }, "launchd"],
  ["darwin", { XPC_SERVICE_NAME: "ai.noxil.gateway" }, "launchd"],
  ["darwin", { LAUNCH_JOB_NAME: "ai.noxil.work", NOXIL_PROFILE: "work" }, "launchd"],
  ["darwin", { LAUNCH_JOB_LABEL: "ai.noxil.mac" }, null],
  ["darwin", macApp, null],
  ["linux", service, null],
  ["linux", service, "systemd", true],
  ["linux", worker, null, true],
  ["linux", foreign, null, true],
  ["win32", { NOXIL_WINDOWS_TASK_NAME: "Noxil Gateway" }, "schtasks"],
  ["win32", service, "schtasks"],
  ["win32", worker, null],
  ["win32", foreign, null],
  ["freebsd", { LAUNCH_JOB_LABEL: "ai.noxil.gateway" }, null],
])("detects %s supervisor from %j", (platform, env, expected, optIn = false) => {
  expect(
    detectRespawnSupervisor(env, platform, {
      includeLinuxNoxilGatewayServiceMarker: optIn,
    }),
  ).toBe(expected);
});

it("keeps external ownership separate from native supervisor detection", () => {
  const env = {
    NOXIL_SUPERVISOR_MODE: "external",
    NOXIL_LAUNCHD_LABEL: "ai.noxil.gateway",
  };

  expect(detectGatewayRespawnSupervisor(env, "darwin")).toBe("external");
  expect(detectRespawnSupervisor(env, "darwin")).toBe("launchd");
});
