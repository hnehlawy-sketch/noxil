import { expect, it } from "vitest";
import {
  resolveGatewayNativeServiceIdentityConflict,
  resolveGatewayProfileSuffix,
  resolveGatewayServiceDescription,
  resolveGatewaySystemdServiceNameCandidates,
  resolveNodeServiceIdentityEnvironment,
} from "./constants.js";

it.each([
  [undefined, "ai.noxil.node", "noxil-node", "Noxil Node", "node"],
  ["default", "ai.noxil.node", "noxil-node", "Noxil Node", "node"],
  ["work", "ai.noxil.node.work", "noxil-node-work", "Noxil Node (work)", "node-work"],
])("scopes node service identities to profile %s", (profile, launchd, systemd, windows, log) => {
  expect(resolveNodeServiceIdentityEnvironment({ NOXIL_PROFILE: profile })).toMatchObject({
    NOXIL_LAUNCHD_LABEL: launchd,
    NOXIL_SYSTEMD_UNIT: systemd,
    NOXIL_WINDOWS_TASK_NAME: windows,
    NOXIL_LOG_PREFIX: log,
  });
});

it.each([
  [undefined, ["noxil-gateway", "noxil"]],
  ["default", ["noxil-gateway", "noxil"]],
  ["lisa", ["noxil-gateway-lisa", "noxil-lisa"]],
  ["node", ["noxil-gateway-node"]],
  ["gateway", ["noxil-gateway-gateway"]],
  ["gateway-lisa", ["noxil-gateway-gateway-lisa"]],
] as const)("resolves canonical and unambiguous legacy candidates for %s", (profile, expected) => {
  expect(resolveGatewaySystemdServiceNameCandidates(profile)).toEqual(expected);
});

it.each([
  ["darwin", "NOXIL_LAUNCHD_LABEL", "ai.noxil.gateway"],
  ["linux", "NOXIL_SYSTEMD_UNIT", "noxil-gateway.service"],
  ["win32", "NOXIL_WINDOWS_TASK_NAME", "\\Noxil Gateway (other)"],
] as const)("rejects %s identity overrides for named profiles", (platform, envKey, value) => {
  expect(
    resolveGatewayNativeServiceIdentityConflict(
      { NOXIL_PROFILE: "work", [envKey]: value },
      platform,
    ),
  ).toMatchObject({ envKey });
});

it.each([
  ["linux", { NOXIL_PROFILE: "work", NOXIL_SYSTEMD_UNIT: "noxil-gateway-work" }],
  ["linux", { NOXIL_SYSTEMD_UNIT: "custom-gateway.service" }],
  ["win32", { NOXIL_PROFILE: "work", NOXIL_WINDOWS_TASK_NAME: "Noxil Gateway (work)" }],
] as const)("accepts canonical or default-profile %s identities: %j", (platform, env) => {
  expect(resolveGatewayNativeServiceIdentityConflict(env, platform)).toBeNull();
});

it("trims whitespace from profile suffixes", () => {
  expect(resolveGatewayProfileSuffix("  staging  ")).toBe("-staging");
});

it.each([
  [{ NOXIL_PROFILE: "work" }, "Noxil Gateway (profile: work)"],
  [{ NOXIL_SERVICE_VERSION: "2026.1.10" }, "Noxil Gateway"],
] as const)(
  "describes the service using profile, not legacy version metadata: %j",
  (env, expected) => {
    expect(resolveGatewayServiceDescription({ env })).toBe(expected);
  },
);
