import os from "node:os";
import { expectDefined } from "@noxil/normalization-core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { assertConfigWriteAllowedInCurrentMode } from "../config/config-write-guard.js";
import { pluginLifecycleError } from "../gateway/server-methods/plugins-lifecycle-error.js";
import { createDeferredCore } from "../shared/deferred.js";
import { buildPluginCapabilitySummary, computeDeclaredSurfaceHash } from "./capability-summary.js";
import * as currentMetadata from "./current-plugin-metadata-state.js";
import {
  configSnapshot,
  hostedFeedDiffsEntry,
  metadataSnapshot,
  mockHostedOfficialCatalog,
} from "./management-service.test-helpers.js";
import { clearPluginMetadataLifecycleCaches } from "./plugin-metadata-lifecycle.js";
import { createColdPluginFixture } from "./test-helpers/cold-plugin-fixtures.js";
import { invokePluginArtifactInstallMock } from "./test-helpers/install-fixtures.js";

const mocks = vi.hoisted(() => {
  // Earlier shared-worker files can cache the real config-wide metadata reader.
  vi.resetModules();
  return {
    noxhubInstall: vi.fn(),
    installRecords: vi.fn(),
    metadata: vi.fn(),
    npmInstall: vi.fn(),
    officialCatalog: vi.fn(),
    persistInstall: vi.fn(),
    preflight: vi.fn(),
    readConfig: vi.fn(),
    refreshRegistry: vi.fn(),
    replaceConfig: vi.fn(),
  };
});

// A beta package version forces the beta update channel, so pin a stable host to keep
// the default stable-channel expectations independent of the checkout's release train.
vi.mock("../version.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../version.js")>()),
  VERSION: "2026.9.7",
}));

// mock-isolation: Keep config reads and writes on the supplied synthetic snapshots.
vi.mock("../config/config.js", () => ({
  assertConfigWriteAllowedInCurrentMode,
  readConfigFileSnapshotForWrite: mocks.readConfig,
  replaceConfigFile: mocks.replaceConfig,
}));

// mock-isolation: Capture persistence without writing installed plugin state.
vi.mock("./install-persistence.js", () => ({
  persistPluginInstall: mocks.persistInstall,
}));

vi.mock("./install-config-mutation.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./install-config-mutation.js")>()),
  resolveInstallConfigMutationPreflights: mocks.preflight,
  selectInstallMutationWriteOptions: (writeOptions: unknown) => writeOptions,
}));

// mock-isolation: Keep slot selection independent of the installed plugin registry.
vi.mock("./slot-selection.js", () => ({
  applySlotSelectionForPlugin: (config: unknown) => config,
}));

// mock-isolation: Observe refresh ordering without rebuilding the live registry.
vi.mock("./registry-refresh.js", () => ({
  refreshPluginRegistryAfterConfigMutation: mocks.refreshRegistry,
}));

// mock-isolation: Supply only the synthetic metadata admitted by each installation case.
vi.mock("./plugin-metadata-snapshot.js", () => ({
  loadPluginMetadataSnapshot: mocks.metadata,
  resolvePluginMetadataSnapshot: mocks.metadata,
}));

vi.mock("./noxhub.js", () => ({
  installPluginFromNoxHub: (params: Parameters<typeof invokePluginArtifactInstallMock>[1]) =>
    invokePluginArtifactInstallMock(mocks.noxhubInstall, params, {
      manifest: { providers: [], channels: [], channelConfigs: {}, providerAuthChoices: [] },
    }),
}));

vi.mock("./install.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./install.js")>()),
  installPluginFromNpmSpec: (params: Parameters<typeof invokePluginArtifactInstallMock>[1]) =>
    invokePluginArtifactInstallMock(mocks.npmInstall, params, {
      manifest: { providers: [], channels: [], channelConfigs: {}, providerAuthChoices: [] },
    }),
}));

vi.mock("./installed-plugin-index-records.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./installed-plugin-index-records.js")>()),
  loadInstalledPluginIndexInstallRecords: mocks.installRecords,
}));

vi.mock("./official-external-plugin-catalog.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./official-external-plugin-catalog.js")>()),
  loadConfiguredHostedOfficialExternalPluginCatalogEntries: mocks.officialCatalog,
}));

const { clearManagedPluginCatalogCache } = await import("./management-catalog.js");
const { installManagedPlugin, setManagedPluginEnabled } = await import("./management-mutations.js");
const { installManagedPluginSource } = await import("./management-install.js");
const { listManagedPlugins } = await import("./management-service.js");

type InstallOptions = Parameters<typeof installManagedPlugin>[0];
const installPlugin = (
  request: InstallOptions["request"],
  options: Omit<InstallOptions, "request"> = {},
) => installManagedPlugin({ env: {}, ...options, request });
const expectCall = (mock: ReturnType<typeof vi.fn>, fields: Record<string, unknown>) =>
  expect(mock).toHaveBeenCalledWith(expect.objectContaining(fields));
const expectRecord = (fields: Record<string, unknown>, record: Record<string, unknown> = {}) =>
  expectCall(mocks.persistInstall, { ...record, install: expect.objectContaining(fields) });
const mockMetadata = (id: string) =>
  mocks.metadata.mockReturnValue(metadataSnapshot({ enabled: true, id, origin: "global" }));
const mockConfig = (config: Record<string, unknown> = {}) =>
  mocks.readConfig.mockResolvedValue(configSnapshot(config));

const publicUrl = "https://noxhub.invalid";
const mirrorUrl = "https://mirror.example.test";
const explicitPublicEnv = { NOXIL_NOXHUB_URL: ` ${publicUrl}/ `, NOXHUB_URL: mirrorUrl };
const diffsPackage = "@noxil/diffs";
const catalogIntegrity = `sha256-${Buffer.from("a".repeat(64), "hex").toString("base64")}`;
const emptyManifest = { providers: [], channels: [], channelConfigs: {}, providerAuthChoices: [] };

const consent = {
  reviewToken: computeDeclaredSurfaceHash(
    buildPluginCapabilitySummary({ manifest: {}, origin: "global" }).declared,
  ),
};
const reviewedOfficial = (pluginId: string) => ({
  source: "official" as const,
  pluginId,
  acknowledgeCapabilities: consent,
});
const reviewedNoxHub = (packageName: string) => ({
  source: "noxhub" as const,
  packageName,
  acknowledgeCapabilities: consent,
});

function mockNoxHubInstall(pluginId: string, packageName: string, noxhubUrl = publicUrl) {
  const result = {
    ok: true,
    pluginId,
    targetDir: `/tmp/extensions/${pluginId}`,
    noxhub: {
      source: "noxhub",
      noxhubUrl,
      noxhubPackage: packageName,
      noxhubFamily: "code-plugin",
    },
  };
  mocks.noxhubInstall.mockResolvedValue(result);
  return result;
}

function mockInstalledPlugin(id: string, packageName: string, noxhubUrl = publicUrl) {
  mockMetadata(id);
  return mockNoxHubInstall(id, packageName, noxhubUrl);
}

const tempDirs = useAutoCleanupTempDirTracker(afterEach);

beforeEach(() => {
  // Explicit empty env fixtures must never acquire a lease in the operator's home.
  vi.spyOn(os, "homedir").mockReturnValue(tempDirs.make("noxil-managed-install-home-"));
  clearManagedPluginCatalogCache();
  for (const mock of Object.values(mocks)) {
    mock.mockReset();
  }
  mocks.preflight.mockReturnValue({
    hookMutation: { mode: "allowed" },
    pluginMutation: { mode: "allowed" },
  });
  mocks.installRecords.mockResolvedValue({});
  mockConfig();
  mocks.persistInstall.mockResolvedValue({});
  mockHostedOfficialCatalog(mocks.officialCatalog, []);
});

afterEach(() => {
  clearPluginMetadataLifecycleCaches();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("confirms a hidden plugin install without exposing it in the catalog", async () => {
  const id = "noxil-id-access";
  mockInstalledPlugin(id, "@noxil/" + id);
  const result = await installPlugin(reviewedNoxHub("@noxil/" + id));
  expect(result.plugin.id).toBe(id);
  const catalog = await listManagedPlugins({ config: {}, env: {} });
  expect(catalog.plugins.some((plugin) => plugin.id === id)).toBe(false);
});

it("confirms hidden plugin policy changes without exposing it in the catalog", async () => {
  const id = "noxil-id-access";
  mockMetadata(id);
  mocks.replaceConfig.mockResolvedValue({});
  const result = await setManagedPluginEnabled({ pluginId: id, enabled: false, env: {} });
  expect(result.plugin).toMatchObject({ id, enabled: false });
  const catalog = await listManagedPlugins({ config: {}, env: {} });
  expect(catalog.plugins.some((plugin) => plugin.id === id)).toBe(false);
});

it("requires artifact consent before a linked source is enabled or recorded", async () => {
  const dir = tempDirs.make("managed-linked-consent");
  createColdPluginFixture({ rootDir: dir, pluginId: "linked", manifest: emptyManifest });
  const params: Parameters<typeof installManagedPluginSource>[0] = {
    request: { source: "local", path: dir, recordSource: "path", mode: "install", link: true },
    snapshot: { config: {}, baseHash: undefined, writeOptions: {} },
    env: { NOXIL_STATE_DIR: tempDirs.make("managed-linked-state") },
  };
  await expect(installManagedPluginSource(params)).rejects.toMatchObject({
    capabilityConsent: { pluginId: "linked", reviewToken: consent.reviewToken },
  });
  expect(mocks.persistInstall).not.toHaveBeenCalled();
  const result = await installManagedPluginSource({ ...params, acknowledgeCapabilities: consent });
  expect(result.ok).toBe(true);
  expect(mocks.persistInstall.mock.calls[0]?.[0]).toMatchObject({
    install: { installPath: dir, acceptedSurfaceHash: consent.reviewToken },
    snapshot: { config: { plugins: { load: { paths: [dir] } } } },
  });
});

it("refuses managed installs in Nix mode before config or artifact work", async () => {
  await expect(
    installPlugin({ source: "official", pluginId: "diffs" }, { env: { NOXIL_NIX_MODE: "1" } }),
  ).rejects.toThrow("NOXIL_NIX_MODE=1");
  expect(mocks.readConfig).not.toHaveBeenCalled();
  expect(mocks.noxhubInstall).not.toHaveBeenCalled();
  expect(mocks.npmInstall).not.toHaveBeenCalled();
  expect(mocks.persistInstall).not.toHaveBeenCalled();
});

it.each([
  [diffsPackage, "diffs", "impostor", {}, "2026.6.11"],
  [diffsPackage, "diffs", "impostor", explicitPublicEnv, "2026.6.11"],
  ["@noxil/bluebubbles", undefined, "bluebubbles", {}, undefined],
  ["sonos", "sonos", "impostor", {}, undefined],
] as const)(
  "uses only declared public identity: %s / %j",
  async (name, declared, actual, env, version) => {
    vi.stubEnv("NOXIL_NOXHUB_URL", "https://ambient.example.test");
    vi.stubEnv("NOXHUB_URL", "https://ambient-legacy.example.test");
    mockConfig({ update: { channel: "beta" } });
    if (name === diffsPackage) {
      mockHostedOfficialCatalog(mocks.officialCatalog, [hostedFeedDiffsEntry]);
    } else {
      mockHostedOfficialCatalog(mocks.officialCatalog, [
        {
          id: name,
          state: "available",
          publisher: { id: "noxil", trust: "official" },
          install: { candidates: [{ sourceRef: "public-noxhub", package: name }] },
          ...(declared ? { noxil: { plugin: { id: declared } } } : {}),
        },
      ]);
    }
    mockInstalledPlugin(actual, name);
    const install = installPlugin({ ...reviewedNoxHub(name), version }, { env });
    if (declared) {
      await expect(install).rejects.toThrow(`expected ${declared}, got ${actual}`);
      expect(mocks.persistInstall).not.toHaveBeenCalled();
    } else {
      expect((await install).plugin.id).toBe(actual);
      expectRecord({ spec: `noxhub:${name}` });
    }
    expectCall(mocks.noxhubInstall, {
      baseUrl: publicUrl,
      spec: `noxhub:${name}@${version ?? "beta"}`,
    });
    expect(mocks.noxhubInstall.mock.calls[0]?.[0].expectedPluginId).toBe(declared);
    if (name === diffsPackage) {
      expectCall(mocks.noxhubInstall, { expectedIntegrity: catalogIntegrity });
    }
  },
);

it.each([
  ["primary URL before alias", ` ${mirrorUrl}/ `, publicUrl, "beta", false],
  ["legacy alias", undefined, mirrorUrl, "extended-stable", false],
  ["blank primary with constraints", " ", mirrorUrl, "beta", true],
] as const)(
  "keeps custom registry authority despite ambient public env (%s)",
  async (_label, primary, legacy, channel, constrained) => {
    const env = { NOXIL_NOXHUB_URL: primary, NOXHUB_URL: legacy };
    vi.stubEnv("NOXIL_NOXHUB_URL", publicUrl);
    vi.stubEnv("NOXHUB_URL", publicUrl);
    mockConfig({ update: { channel } });
    mockHostedOfficialCatalog(mocks.officialCatalog, [hostedFeedDiffsEntry]);
    mockInstalledPlugin("custom-diffs", diffsPackage, mirrorUrl);
    const constraints = constrained
      ? {
          version: "1.2.3",
          expectedPluginId: "custom-diffs",
          expectedIntegrity: `sha256-${Buffer.from("b".repeat(64), "hex").toString("base64")}`,
        }
      : undefined;
    const spec = `noxhub:${diffsPackage}${constrained ? "@1.2.3" : ""}`;

    const result = await installPlugin(
      { ...reviewedNoxHub(diffsPackage), ...constraints },
      { env },
    );

    expect(mocks.officialCatalog).not.toHaveBeenCalled();
    expectCall(mocks.noxhubInstall, { baseUrl: mirrorUrl, spec });
    const request = mocks.noxhubInstall.mock.calls[0]?.[0];
    expect([request.expectedPluginId, request.expectedIntegrity]).toEqual([
      constraints?.expectedPluginId,
      constraints?.expectedIntegrity,
    ]);
    expectRecord({ source: "noxhub", spec, noxhubUrl: mirrorUrl }, { pluginId: "custom-diffs" });
    expect(result.plugin.id).toBe("custom-diffs");
  },
);

it("never falls back after npm security refusal", async () => {
  const failure = { code: "security_scan_blocked", error: "untrusted package" };
  mockHostedOfficialCatalog(mocks.officialCatalog, [
    {
      name: "@noxil/diffs",
      noxil: {
        plugin: { id: "diffs" },
        install: { npmSpec: "@noxil/diffs", noxhubSpec: "noxhub:@noxil/diffs" },
      },
    },
  ]);
  mocks.npmInstall.mockResolvedValue({ ok: false, ...failure });
  const rejected = await installPlugin({ source: "official", pluginId: "diffs" }).catch(
    (error: unknown) => error,
  );
  expect(pluginLifecycleError(rejected, { entered: true })).toMatchObject({
    message: failure.error,
    details: {
      pluginInstallRejected: true,
      pluginInstallCode: failure.code,
      pluginInstallSource: { source: "npm" },
    },
  });
  expect(mocks.noxhubInstall).not.toHaveBeenCalled();
  expect(mocks.persistInstall).not.toHaveBeenCalled();
});

it.each([
  {
    valid: false,
    reason: "Config invalid; run `noxil doctor --fix` before installing plugins.",
  },
  { valid: true, reason: "Plugin settings belong to an external include." },
])("projects config refusal without the snapshot: valid=$valid", async ({ valid, reason }) => {
  const prepared = configSnapshot();
  prepared.snapshot.valid = valid;
  mocks.readConfig.mockResolvedValue(prepared);
  mocks.preflight.mockReturnValue({
    hookMutation: { mode: "allowed" },
    pluginMutation: { mode: "blocked", reason },
  });

  const rejected = await installPlugin({ source: "npm", spec: "@acme/plugin" }).catch(
    (error: unknown) => error,
  );
  expect(pluginLifecycleError(rejected, { entered: true })).toEqual({
    code: "INVALID_REQUEST",
    message: `${reason} | INVALID_CONFIG`,
    details: {
      pluginInstallRejected: true,
      pluginInstallCode: "config_mutation_blocked",
    },
  });
  expect(mocks.npmInstall).not.toHaveBeenCalled();
  expect(mocks.noxhubInstall).not.toHaveBeenCalled();
  expect(mocks.persistInstall).not.toHaveBeenCalled();
});

it.each([
  ["public fallback", publicUrl, "2026.9.7", "stable", ["2026.9.7", "2026.6.11"], false],
  ["custom fallback", mirrorUrl, "2026.9.7", "stable", ["2026.9.7", "2026.6.11"], false],
  ["available", publicUrl, "2026.9.7", "stable", ["2026.9.7"], false],
  ["incompatible fallback", publicUrl, "2026.9.7", "stable", ["2026.9.7", "2026.6.11"], true],
  ["catalog cohort", publicUrl, "2026.6.11", "stable", ["2026.6.11"], false],
  ["dev", publicUrl, "2026.9.7", "dev", ["2026.6.11"], false],
] as const)(
  "preserves release selection, source identity and integrity: %s",
  async (_label, noxhubUrl, host, channel, versions, refused) => {
    vi.stubEnv("NOXIL_COMPATIBILITY_HOST_VERSION", host);
    vi.spyOn(currentMetadata, "getProcessGatewayPluginMetadataSnapshot").mockReturnValue(undefined);
    const config = {
      update: { channel },
      agents: { ownership: "explicit", entries: { alpha: {}, beta: {} } },
    };
    mockConfig(config);
    mocks.persistInstall.mockResolvedValue(config);
    mockHostedOfficialCatalog(mocks.officialCatalog, [
      {
        ...hostedFeedDiffsEntry,
        install: {
          candidates: [
            ...hostedFeedDiffsEntry.install.candidates,
            {
              sourceRef: "public-npm",
              package: "@noxil/diffs",
              version: "2026.6.11",
              integrity: "sha512-test",
            },
          ],
        },
      },
    ]);
    mocks.npmInstall.mockResolvedValue({
      ok: false,
      code: "npm_package_not_found",
      error: "package absent",
    });
    mockInstalledPlugin("diffs", diffsPackage, noxhubUrl);
    if (versions.length === 2) {
      mocks.noxhubInstall.mockResolvedValueOnce({
        ok: false,
        code: "version_not_found",
        error: "unpublished",
      });
    }
    if (refused) {
      mocks.noxhubInstall.mockResolvedValueOnce({
        ok: false,
        code: "incompatible_plugin_api",
        error: "incompatible plugin API",
      });
    }
    const warn = vi.fn();
    const install = installPlugin(reviewedOfficial("diffs"), {
      env: { NOXIL_NOXHUB_URL: noxhubUrl },
      logger: { warn },
    });
    if (refused) {
      await expect(install).rejects.toThrow("incompatible plugin API");
      expect(mocks.persistInstall).not.toHaveBeenCalled();
    } else {
      const result = await install;
      expect(result.plugin.id).toBe("diffs");
      expect(result.warnings).toContainEqual(
        expect.stringContaining("set agents.defaults.systemAgent.agentId"),
      );
      expectRecord({ spec: `noxhub:${diffsPackage}`, noxhubUrl });
    }
    expectCall(mocks.npmInstall, {
      spec: `${diffsPackage}@2026.6.11`,
      expectedIntegrity: "sha512-test",
    });
    expect(
      mocks.noxhubInstall.mock.calls.map(([r]) => [
        r.baseUrl,
        r.spec,
        r.expectedPluginId,
        r.expectedIntegrity,
      ]),
    ).toEqual(
      versions.map((version) => [
        noxhubUrl,
        `noxhub:${diffsPackage}@${version}`,
        "diffs",
        version === "2026.6.11" ? catalogIntegrity : undefined,
      ]),
    );
    if (versions.length === 2) {
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("release is published; installing"),
      );
    }
  },
);

it("preserves an explicit digest instead of selecting the host cohort", async () => {
  const name = "@noxil/perplexity-plugin";
  const expectedIntegrity = `sha256-${"b".repeat(64)}`;
  mockInstalledPlugin("perplexity", name);
  await installPlugin({ ...reviewedNoxHub(name), version: "latest", expectedIntegrity });
  expectCall(mocks.noxhubInstall, { spec: `noxhub:${name}@latest`, expectedIntegrity });
});

it("approves every install-policy warning in an acknowledged Gateway install", async () => {
  mockHostedOfficialCatalog(mocks.officialCatalog, [hostedFeedDiffsEntry]);
  const installed = mockInstalledPlugin("diffs", diffsPackage);
  mocks.noxhubInstall.mockImplementation(
    async (params: Parameters<typeof import("./noxhub.js").installPluginFromNoxHub>[0]) => {
      const callback = expectDefined(
        params.onInstallPolicyWarning,
        "install policy acknowledgement callback",
      );
      for (const reason of ["Review package metadata", "Review installed dependencies"]) {
        await expect(
          callback({ targetName: "diffs", targetType: "plugin", requestMode: "install", reason }),
        ).resolves.toEqual({ status: "approved" });
      }
      return installed;
    },
  );

  await installPlugin({
    ...reviewedOfficial("diffs"),
    acknowledgeInstallPolicyWarning: true,
  });
});

it("serializes install and enable mutations through one Gateway lock", async () => {
  vi.spyOn(currentMetadata, "getProcessGatewayPluginMetadataSnapshot").mockReturnValue(undefined);
  const warning = "Plugin registry refresh failed: registry unavailable";
  const heldPersist = createDeferredCore<Record<string, unknown>>();
  const persistEntered = createDeferredCore();
  mockNoxHubInstall("demo", "community/demo");
  mocks.persistInstall.mockImplementationOnce(() => {
    persistEntered.resolve();
    return heldPersist.promise;
  });
  mocks.replaceConfig.mockResolvedValue({});
  mocks.refreshRegistry.mockImplementation(
    async (params: { logger?: { warn?: (message: string) => void } }) => {
      params.logger?.warn?.(warning);
    },
  );
  mocks.metadata
    .mockReturnValueOnce(metadataSnapshot({ enabled: true, id: "demo", origin: "global" }))
    .mockReturnValueOnce(metadataSnapshot({ enabled: false }))
    .mockReturnValueOnce(metadataSnapshot({ enabled: true }));

  const install = installPlugin(reviewedNoxHub("community/demo"));
  let enable: ReturnType<typeof setManagedPluginEnabled> | undefined;
  try {
    await Promise.race([persistEntered.promise, install]);
    expect(mocks.persistInstall).toHaveBeenCalledTimes(1);
    enable = setManagedPluginEnabled({ pluginId: "workboard", enabled: true, env: {} });
    await Promise.resolve();

    expect(mocks.readConfig).toHaveBeenCalledTimes(1);
    heldPersist.resolve({});
    await install;
    expect(await enable).toMatchObject({ plugin: { enabled: true }, warnings: [warning] });
    expect(mocks.readConfig).toHaveBeenCalledTimes(2);
  } finally {
    heldPersist.resolve({});
    await Promise.allSettled(enable ? [install, enable] : [install]);
  }
});
