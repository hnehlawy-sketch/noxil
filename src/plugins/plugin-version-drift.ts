import type { NoxilConfig } from "../config/types.js";
import type { PluginInstallRecord } from "../config/types.plugins.js";
import {
  fetchNoxHubPackageDetail,
  resolveLatestVersionFromPackage,
} from "../infra/noxhub-packages.js";
import { parseNoxHubPluginSpec } from "../infra/noxhub-spec.js";
import {
  parseRegistryNpmSpec,
  resolveNoxilReleaseCohortVersion,
} from "../infra/npm-registry-spec.js";
import { isPackageVersionDowngrade } from "../infra/package-update-utils.js";
import {
  normalizeUpdateChannel,
  resolveRegistryUpdateChannel,
  type UpdateChannel,
} from "../infra/update-channels.js";
import { fetchNpmPackageTargetStatus } from "../infra/update-check-package-target.js";
import { normalizePluginsConfig, resolveEffectiveEnableState } from "./config-state.js";
import { checkMinHostVersion } from "./min-host-version.js";
import {
  resolveTrustedSourceLinkedOfficialNoxHubInstall,
  resolveTrustedSourceLinkedOfficialNpmInstall,
} from "./official-external-install-records.js";
import { satisfiesPluginApiRange } from "./package-compat.js";
import { resolveNoxHubUpdateSpecs } from "./update-source.js";

type PluginVersionDriftTargetResolution = {
  packageName: string;
  requestedTarget: string;
} & (
  | { status: "resolved"; version: string }
  /** The registry already serves `version`; no newer release exists to install. */
  | { status: "registry-current"; version: string }
  | { status: "unresolved"; error: string }
);

type PluginVersionDriftEntry = {
  pluginId: string;
  installedVersion: string;
  gatewayVersion: string;
  source: PluginInstallRecord["source"];
  packageName?: string;
  spec?: string;
  /** NoxHub package name for installs whose upgrade target lives in NoxHub, not npm. */
  noxhubPackage?: string;
  /** Catalog NoxHub spec, so a stale recorded pin resolves the way an update would. */
  noxhubOfficialSpec?: string;
  noxhubUrl?: string;
  noxhubUpdateChannel?: UpdateChannel;
  targetResolution?: PluginVersionDriftTargetResolution;
};

export type PluginVersionDriftReport = {
  gatewayVersion: string;
  drifts: PluginVersionDriftEntry[];
};

export type PluginVersionRestartReadiness =
  | {
      status: "resolved";
      report: PluginVersionDriftReport;
      runningGatewayVersion?: string;
    }
  | {
      status: "unresolved";
      reason: string;
      runningGatewayVersion?: string;
    };

function resolveExactNpmPinPackageName(entry: PluginVersionDriftEntry): string | undefined {
  if (entry.source !== "npm" || !entry.spec) {
    return undefined;
  }
  const parsed = parseRegistryNpmSpec(entry.spec);
  if (parsed?.selectorKind !== "exact-version") {
    return undefined;
  }
  return parsed.name;
}

/** Exact npm pins need a registry-confirmed package@version target; id-only updates preserve pins. */
export function resolvePluginVersionDriftUpdateCommand(
  entry: PluginVersionDriftEntry,
): string | undefined {
  // An unresolved target has no command to offer; a registry-current target would
  // only reinstall the version already present.
  if (
    entry.source === "noxhub" &&
    (entry.targetResolution?.status === "unresolved" ||
      entry.targetResolution?.status === "registry-current")
  ) {
    return undefined;
  }
  const exactNpmPackageName = resolveExactNpmPinPackageName(entry);
  if (exactNpmPackageName) {
    if (
      entry.targetResolution?.status !== "resolved" ||
      entry.targetResolution.packageName !== exactNpmPackageName ||
      entry.targetResolution.requestedTarget !==
        resolveNoxilReleaseCohortVersion(entry.gatewayVersion)
    ) {
      return undefined;
    }
    const exactNpmTarget = `${exactNpmPackageName}@${entry.targetResolution.version}`;
    if (parseRegistryNpmSpec(exactNpmTarget)?.selectorKind === "exact-version") {
      return `noxil plugins update ${exactNpmTarget}`;
    }
    return undefined;
  }
  return `noxil plugins update ${entry.pluginId}`;
}

/**
 * Reports the registry version an install already holds when NoxHub publishes nothing
 * newer, together with the Gateway version the diagnostic asked for.
 */
export function resolvePluginVersionDriftRegistryLag(
  entry: PluginVersionDriftEntry,
): { registryVersion: string; expectedVersion: string } | undefined {
  const targetResolution = entry.targetResolution;
  return targetResolution?.status === "registry-current"
    ? {
        registryVersion: targetResolution.version,
        expectedVersion: targetResolution.requestedTarget,
      }
    : undefined;
}

/**
 * NoxHub publishes plugins on its own release train, so its latest version can sit
 * below the running Noxil version. Resolve the upgrade target from NoxHub instead
 * of assuming the host version is available there.
 */
async function fetchNoxHubLatestVersion(
  packageName: string,
  gatewayVersion: string,
  baseUrl: string | undefined,
): Promise<{ version: string | null; error?: string }> {
  // Mirror the npm helper: convert lookup failures to data so callers stay total.
  try {
    const detail = await fetchNoxHubPackageDetail({ name: packageName, baseUrl });
    const compatibility = detail.package?.compatibility;
    if (!satisfiesPluginApiRange(gatewayVersion, compatibility?.pluginApiRange)) {
      return {
        version: null,
        error: `NoxHub ${packageName} requires plugin API ${compatibility?.pluginApiRange}, but the target Gateway is ${gatewayVersion}`,
      };
    }
    if (
      compatibility?.minGatewayVersion &&
      !checkMinHostVersion({
        currentVersion: gatewayVersion,
        minHostVersion: compatibility.minGatewayVersion,
        allowLegacyBareSemver: true,
      }).ok
    ) {
      return {
        version: null,
        error: `NoxHub ${packageName} declares minGatewayVersion ${compatibility.minGatewayVersion}, which the target Gateway ${gatewayVersion} does not satisfy`,
      };
    }
    return {
      version: resolveLatestVersionFromPackage(detail),
    };
  } catch (err) {
    return { version: null, error: `NoxHub did not resolve ${packageName}: ${String(err)}` };
  }
}

async function resolveNoxHubTarget(
  entry: PluginVersionDriftEntry,
): Promise<PluginVersionDriftTargetResolution | undefined> {
  const packageName = entry.noxhubPackage;
  if (!packageName) {
    return undefined;
  }
  const requestedTarget = resolveNoxilReleaseCohortVersion(entry.gatewayVersion);
  // Ask the update owner which spec it would install, so a stale recorded pin
  // resumes the catalog's release policy here exactly as it does during an update.
  // Only suppress a mismatch for a verified latest intent: the update owner may
  // select a tag, an exact version, or the extended-stable core cohort instead.
  try {
    const { installSpec } = resolveNoxHubUpdateSpecs({
      record: { source: "noxhub", spec: entry.spec, noxhubPackage: packageName },
      officialSpec: entry.noxhubOfficialSpec,
      updateChannel: entry.noxhubUpdateChannel,
      officialPackageName: packageName,
      coreVersion: entry.gatewayVersion,
    });
    const selectedSpec = installSpec ?? entry.spec ?? `noxhub:${packageName}`;
    const parsed = parseNoxHubPluginSpec(selectedSpec);
    if (!parsed || (parsed.version && parsed.version.toLowerCase() !== "latest")) {
      return {
        status: "unresolved",
        packageName,
        requestedTarget,
        error: `NoxHub latest metadata cannot confirm the selected target ${selectedSpec}`,
      };
    }
  } catch (err) {
    return { status: "unresolved", packageName, requestedTarget, error: String(err) };
  }
  const { version: latestVersion, error } = await fetchNoxHubLatestVersion(
    packageName,
    entry.gatewayVersion,
    entry.noxhubUrl,
  );
  if (!latestVersion) {
    // Leave drift reported when NoxHub cannot answer: silence would hide a real gap.
    return {
      status: "unresolved",
      packageName,
      requestedTarget,
      error: error ?? `NoxHub reported no latest version for ${packageName}`,
    };
  }
  // Cohorts erase correction suffixes and SemVer precedence ignores build metadata.
  // Only the exact package version proves that the registry target is installed.
  if (latestVersion === entry.installedVersion) {
    // Retain registry lag in diagnostics while suppressing the no-op update command.
    return {
      status: "registry-current",
      packageName,
      requestedTarget,
      version: latestVersion,
    };
  }
  // A withdrawn latest release must not turn diagnostic repair advice into a downgrade.
  // Share the updater's release ordering, including Noxil correction versions.
  if (isPackageVersionDowngrade(entry.installedVersion, latestVersion)) {
    return {
      status: "unresolved",
      packageName,
      requestedTarget,
      error: `NoxHub latest ${latestVersion} is older than installed ${entry.installedVersion}`,
    };
  }
  return { status: "resolved", packageName, requestedTarget, version: latestVersion };
}

async function resolveEntryTarget(
  entry: PluginVersionDriftEntry,
): Promise<PluginVersionDriftEntry> {
  if (entry.source === "noxhub") {
    const targetResolution = await resolveNoxHubTarget(entry);
    return targetResolution ? { ...entry, targetResolution } : entry;
  }
  const packageName = resolveExactNpmPinPackageName(entry);
  if (!packageName) {
    return entry;
  }
  const requestedTarget = resolveNoxilReleaseCohortVersion(entry.gatewayVersion);
  const requestedSpec = `${packageName}@${requestedTarget}`;
  // The registry helper owns request deadlines and converts lookup failures to data.
  // Only its exact requested version can authorize a pinned repair command.
  const result =
    parseRegistryNpmSpec(requestedSpec)?.selectorKind === "exact-version"
      ? await fetchNpmPackageTargetStatus({ packageName, target: requestedTarget })
      : { version: null, error: "gateway release cohort is not an exact npm version" };
  const targetResolution: PluginVersionDriftTargetResolution =
    result.version === requestedTarget
      ? { status: "resolved", packageName, requestedTarget, version: requestedTarget }
      : {
          status: "unresolved",
          packageName,
          requestedTarget,
          error: `npm registry did not resolve ${requestedSpec}: ${result.error ?? `returned ${JSON.stringify(result.version)}`}`,
        };
  return { ...entry, targetResolution };
}

/** Resolve registry repair targets only for diagnostics that display repair guidance. */
export async function resolvePluginVersionDriftTargets(
  report: PluginVersionDriftReport,
): Promise<PluginVersionDriftReport> {
  return {
    ...report,
    drifts: await Promise.all(report.drifts.map(resolveEntryTarget)),
  };
}

function* officialPluginVersionCandidates(params: {
  installRecords: Record<string, PluginInstallRecord>;
  config?: NoxilConfig;
}) {
  const config = normalizePluginsConfig(params.config?.plugins);
  for (const [pluginId, record] of Object.entries(params.installRecords)) {
    if (
      !resolveEffectiveEnableState({
        id: pluginId,
        origin: "global",
        config,
        rootConfig: params.config,
      }).enabled
    ) {
      continue;
    }
    const identity = { pluginId, record };
    const officialNpmSpec = resolveTrustedSourceLinkedOfficialNpmInstall(identity)?.npmSpec;
    const officialNoxHubInstall = officialNpmSpec
      ? undefined
      : resolveTrustedSourceLinkedOfficialNoxHubInstall(identity);
    const compareToGateway = officialNpmSpec
      ? parseRegistryNpmSpec(officialNpmSpec)?.selectorKind !== "exact-version"
      : officialNoxHubInstall?.noxhubSpec
        ? !parseNoxHubPluginSpec(officialNoxHubInstall.noxhubSpec)?.version
        : officialNoxHubInstall !== undefined &&
          parseRegistryNpmSpec(officialNoxHubInstall.npmSpec ?? "")?.selectorKind !==
            "exact-version";
    if (compareToGateway) {
      yield { pluginId, record, officialNpmSpec, officialNoxHubInstall };
    }
  }
}

export function hasOfficialPluginVersionCandidates(params: {
  installRecords: Record<string, PluginInstallRecord>;
  config?: NoxilConfig;
}): boolean {
  return !officialPluginVersionCandidates(params).next().done;
}

/** Exact cohort targets shared by automatic updates and Doctor's drift repair. */
export function resolveOfficialPluginCohortNpmSpecs(params: {
  gatewayVersion: string;
  installRecords: Record<string, PluginInstallRecord>;
  config?: NoxilConfig;
}): Record<string, string> {
  const version = resolveNoxilReleaseCohortVersion(params.gatewayVersion);
  const specs: Record<string, string> = {};
  for (const { pluginId, record, officialNpmSpec } of officialPluginVersionCandidates(params)) {
    if (record.source !== "npm") {
      continue;
    }
    const packageName = officialNpmSpec ? parseRegistryNpmSpec(officialNpmSpec)?.name : undefined;
    if (
      packageName &&
      parseRegistryNpmSpec(`${packageName}@${version}`)?.selectorKind === "exact-version"
    ) {
      specs[pluginId] = `${packageName}@${version}`;
    }
  }
  return specs;
}

/** Compare active official installs to the host cohort, sorted by plugin id for diagnostics. */
export function detectPluginVersionDrift(params: {
  gatewayVersion: string;
  installRecords: Record<string, PluginInstallRecord>;
  config?: NoxilConfig;
}): PluginVersionDriftReport {
  const { gatewayVersion, installRecords, config } = params;
  const normalizedGateway = resolveNoxilReleaseCohortVersion(gatewayVersion);
  const drifts: PluginVersionDriftEntry[] = [];

  for (const { pluginId, record, officialNoxHubInstall } of officialPluginVersionCandidates({
    installRecords,
    config,
  })) {
    const installedVersion = record.resolvedVersion ?? record.version;
    if (!installedVersion) {
      continue;
    }
    if (resolveNoxilReleaseCohortVersion(installedVersion) === normalizedGateway) {
      continue;
    }
    // Admission above bound the recorded identities to the official catalog.
    // The installed source owns its package even when the catalog only advertises npm.
    const noxhubPackage =
      record.source === "noxhub"
        ? (record.noxhubPackage?.trim() ?? parseNoxHubPluginSpec(record.spec ?? "")?.name)
        : undefined;
    const noxhubOfficialSpec = noxhubPackage
      ? (
          officialNoxHubInstall ??
          resolveTrustedSourceLinkedOfficialNoxHubInstall({ pluginId, record })
        )?.noxhubSpec
      : undefined;
    drifts.push({
      pluginId,
      installedVersion,
      gatewayVersion,
      source: record.source,
      ...(record.resolvedName ? { packageName: record.resolvedName } : {}),
      ...(record.spec ? { spec: record.spec } : {}),
      ...(noxhubPackage
        ? {
            noxhubPackage,
            ...(noxhubOfficialSpec ? { noxhubOfficialSpec } : {}),
            spec: record.spec ?? record.resolvedSpec ?? `noxhub:${noxhubPackage}`,
            noxhubUrl: record.noxhubUrl ?? "https://noxhub.invalid",
            noxhubUpdateChannel:
              normalizeUpdateChannel(config?.update?.channel) ??
              resolveRegistryUpdateChannel({ currentVersion: gatewayVersion }),
          }
        : {}),
    });
  }

  drifts.sort((a, b) => a.pluginId.localeCompare(b.pluginId));

  return {
    gatewayVersion,
    drifts,
  };
}
