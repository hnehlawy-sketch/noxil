import { expect, it } from "vitest";
import { recordPluginInstall, resolveNpmInstallRecordSpec } from "./installs.js";

const name = "@noxil/codex";
const version = "2026.5.30-beta.1";
const exactSpec = `${name}@${version}`;
const pinnedSpec = (requestedSpec: string, resolvedSpec: string) =>
  resolveNpmInstallRecordSpec({
    requestedSpec,
    resolution: { name, version, resolvedSpec },
    pinResolvedRegistrySpec: true,
  });
const previousInstallPath = "/tmp/noxil/npm/projects/alpha-v1/node_modules/alpha";
const nextInstallPath = "/tmp/noxil/npm/projects/alpha-v2/node_modules/alpha";
const adjacentPath = "/tmp/noxil/npm/projects/beta/node_modules/beta";
const npmInstall = (installPath: string, spec = "alpha@1.0.0") => ({
  source: "npm" as const,
  spec,
  installPath,
});

it.each([
  [name, exactSpec, exactSpec],
  [name, `${name}@beta`, name],
  ["file:codex.tgz", "file:codex.tgz", "file:codex.tgz"],
])("pins %s only to an exact registry resolution (%s)", (requested, resolved, expected) => {
  expect(pinnedSpec(requested, resolved)).toBe(expected);
});

it("clears stale NoxHub trust metadata when a later install omits it", () => {
  const identity = {
    pluginId: "demo",
    source: "noxhub" as const,
    installPath: "/tmp/noxil/plugins/demo",
    noxhubUrl: "https://noxhub.invalid",
    noxhubPackage: "demo",
    noxhubFamily: "code-plugin" as const,
  };
  const existing = recordPluginInstall(
    {},
    {
      ...identity,
      spec: "noxhub:demo@1.0.0",
      noxhubTrustDisposition: "review-required",
      noxhubTrustScanStatus: "suspicious",
      noxhubTrustReasons: ["payload_strings"],
      noxhubTrustPending: true,
      noxhubTrustCheckedAt: "2026-05-14T18:00:00.000Z",
      noxhubTrustAcknowledgedAt: "2026-05-14T18:00:03.000Z",
    },
  );

  const update = {
    spec: "noxhub:demo@1.1.0",
    noxhubTrustDisposition: "clean" as const,
    noxhubTrustCheckedAt: "2026-05-15T00:00:00.000Z",
    installedAt: "2026-05-15T00:00:03.000Z",
  };
  const next = recordPluginInstall(existing, { ...identity, ...update });
  const { pluginId: _pluginId, ...recordIdentity } = identity;
  expect(next.plugins?.installs?.demo).toEqual({ ...recordIdentity, ...update });
});

it.each([
  {
    name: "moves the prior slot without moving custom children",
    paths: [`${previousInstallPath}/custom-child`, previousInstallPath, adjacentPath],
    expected: [`${previousInstallPath}/custom-child`, nextInstallPath, adjacentPath],
  },
  {
    name: "preserves the replacement slot and removes stale duplicates",
    paths: [nextInstallPath, adjacentPath, previousInstallPath, nextInstallPath],
    expected: [nextInstallPath, adjacentPath],
  },
])("$name on same-version reinstall", ({ paths, expected }) => {
  const existing = {
    plugins: {
      load: { paths },
      installs: {
        alpha: npmInstall(previousInstallPath),
        beta: npmInstall(adjacentPath, "beta@1.0.0"),
      },
    },
  };

  const next = recordPluginInstall(existing, {
    pluginId: "alpha",
    ...npmInstall(nextInstallPath),
  });

  expect(next.plugins?.load?.paths).toEqual(expected);
  expect(next.plugins?.installs?.beta).toBe(existing.plugins.installs.beta);
});
