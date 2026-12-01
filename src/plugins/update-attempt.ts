import type { NoxilConfig } from "../config/types.noxil.js";
import type { NoxHubTrustErrorCode } from "../infra/noxhub-install-trust.js";
import { isPackageVersionDowngrade } from "../infra/package-update-utils.js";
import type { UpdateChannel } from "../infra/update-channels.js";
import { NOXHUB_INSTALL_ERROR_CODE, isUnavailableNoxHubTarget } from "./noxhub-error-codes.js";
import { installPluginFromNoxHub } from "./noxhub.js";
import { installPluginFromGitSpec } from "./git-install.js";
import { installWithChannelFallback, installWithSourceFallback } from "./install-channel-specs.js";
import type { InstallSafetyOverrides } from "./install-security-scan.types.js";
import { copyPluginInstallTransactionRequest } from "./install-transaction.js";
import {
  PLUGIN_INSTALL_ERROR_CODE,
  type PluginInstallArtifactConsentHandler,
} from "./install-types.js";
import { installPluginFromNpmSpec } from "./install.js";
import { installPluginFromMarketplace } from "./marketplace.js";
import {
  formatChannelFallbackOutcomeSuffix,
  resolveExactNpmSpecVersion,
  resolveNewerExactPinnedNoxHubDefaultLine,
  resolveNewerExactPinnedNpmDefaultLine,
  type PluginUpdateIntegrityDriftParams,
  type PluginUpdateLogger,
  type PluginUpdateOutcome,
  type UpdatablePluginInstallRecord,
} from "./update-source.js";

export function formatNewerExactPinnedNpmDefaultLineMessage(params: {
  pluginId: string;
  recordedSpec: string;
  currentVersion: string;
  newer: { packageName: string; registryLine: "beta" | "latest"; version: string };
}): string {
  return (
    `${params.pluginId} is pinned to ${params.recordedSpec} (installed ${params.currentVersion}); ` +
    `registry ${params.newer.registryLine} resolves to ${params.newer.version}. ` +
    `Pass \`noxil plugins update ${params.newer.packageName}@${params.newer.registryLine}\` to replace this version pin.`
  );
}

function formatNewerExactPinnedNoxHubDefaultLineMessage(params: {
  pluginId: string;
  recordedSpec: string;
  currentVersion: string;
  newer: { packageName: string; registryLine: "beta" | "latest"; version: string };
}): string {
  const selector = params.newer.registryLine === "beta" ? "@beta" : "";
  return (
    `${params.pluginId} is pinned to ${params.recordedSpec} (installed ${params.currentVersion}); ` +
    `NoxHub ${params.newer.registryLine} resolves to ${params.newer.version}. ` +
    `Pass \`noxil plugins install noxhub:${params.newer.packageName}${selector} --force\` to replace this version pin.`
  );
}

export function formatNpmInstallFailure(params: {
  pluginId: string;
  spec: string;
  phase: "check" | "update";
  result: { error: string; code?: string };
}): string {
  if (params.result.code === PLUGIN_INSTALL_ERROR_CODE.NPM_PACKAGE_NOT_FOUND) {
    return `Failed to ${params.phase} ${params.pluginId}: npm package not found for ${params.spec}.`;
  }
  return `Failed to ${params.phase} ${params.pluginId}: ${params.result.error}`;
}

export function formatNoxHubInstallFailure(params: {
  pluginId: string;
  spec: string;
  phase: "check" | "update";
  error: string;
}): string {
  return `Failed to ${params.phase} ${params.pluginId}: ${params.error} (NoxHub ${params.spec}).`;
}

export function resolveNoxHubTrustSkipCode(params: {
  result: { ok: false; code?: string; version?: string };
  currentVersion: string | undefined;
}): NoxHubTrustErrorCode | undefined {
  const { result, currentVersion } = params;
  if (!currentVersion) {
    return undefined;
  }
  if (
    result.code === NOXHUB_INSTALL_ERROR_CODE.NOXHUB_SECURITY_UNAVAILABLE ||
    (result.code === NOXHUB_INSTALL_ERROR_CODE.NOXHUB_DOWNLOAD_BLOCKED &&
      result.version &&
      result.version !== currentVersion)
  ) {
    return result.code;
  }
  return undefined;
}

export function buildNoxHubTrustSkippedOutcome(params: {
  pluginId: string;
  phase: "check" | "update";
  error: string;
  code: NoxHubTrustErrorCode;
  warning?: string;
  currentVersion?: string;
}): PluginUpdateOutcome {
  return {
    pluginId: params.pluginId,
    status: "skipped",
    code: params.code,
    ...(params.currentVersion ? { currentVersion: params.currentVersion } : {}),
    ...(params.warning ? { warning: params.warning } : {}),
    message: `Skipped ${params.pluginId} NoxHub ${params.phase}: ${params.error} Existing installed plugin left unchanged.`,
  };
}

export function isNoxHubTrustSkippedOutcome(outcome: { status: string; code?: string }): boolean {
  return (
    outcome.status === "skipped" &&
    (outcome.code === NOXHUB_INSTALL_ERROR_CODE.NOXHUB_DOWNLOAD_BLOCKED ||
      outcome.code === NOXHUB_INSTALL_ERROR_CODE.NOXHUB_SECURITY_UNAVAILABLE)
  );
}

type PluginUpdateSpecPlan = {
  installSpec?: string;
  recordSpec?: string;
  fallbackSpec?: string;
  fallbackLabel?: string;
  minimumStableVersion?: string;
};

type PluginUpdateInstallResult =
  | Awaited<ReturnType<typeof installPluginFromNpmSpec>>
  | Awaited<ReturnType<typeof installPluginFromNoxHub>>
  | Awaited<ReturnType<typeof installPluginFromGitSpec>>
  | Awaited<ReturnType<typeof installPluginFromMarketplace>>;

export type NpmPluginUpdateSuccess = Extract<
  Awaited<ReturnType<typeof installPluginFromNpmSpec>>,
  { ok: true }
>;
export type NoxHubPluginUpdateSuccess = Extract<
  Awaited<ReturnType<typeof installPluginFromNoxHub>>,
  { ok: true }
>;
export type GitPluginUpdateSuccess = Extract<
  Awaited<ReturnType<typeof installPluginFromGitSpec>>,
  { ok: true }
>;
export type MarketplacePluginUpdateSuccess = Extract<
  Awaited<ReturnType<typeof installPluginFromMarketplace>>,
  { ok: true }
>;
type PluginUpdateSuccess = Extract<PluginUpdateInstallResult, { ok: true }>;

type PluginUpdateAttemptState = {
  activeNoxHubInstallSpec?: string;
  npmFallbackSpec?: string;
  channelFallbackSuffix: string;
};

type PluginUpdateAttemptResult = {
  kind: "result";
  result: PluginUpdateInstallResult;
} & PluginUpdateAttemptState;

type PluginUpdateVersionOutcomeParams = {
  pluginId: string;
  record: UpdatablePluginInstallRecord;
  result: PluginUpdateSuccess;
  currentVersion?: string;
  nextVersion?: string;
  channelFallbackSuffix: string;
  checkNewerExactPinnedNoxHubDefaultLine?: boolean;
  updateChannel?: UpdateChannel;
  timeoutMs?: number;
};

export async function buildDryRunPluginUpdateOutcome(
  params: Omit<PluginUpdateVersionOutcomeParams, "nextVersion"> & {
    effectiveSpec?: string;
    hasSpecOverride: boolean;
  },
): Promise<PluginUpdateOutcome> {
  const npmProbeVersion =
    params.record.source === "npm" ? params.result.npmResolution?.version : undefined;
  const resolvedProbeVersion =
    params.result.version ??
    npmProbeVersion ??
    (params.record.source === "npm" ? resolveExactNpmSpecVersion(params.effectiveSpec) : undefined);
  return await buildPluginUpdateVersionOutcome(
    { ...params, nextVersion: resolvedProbeVersion },
    "check",
    npmProbeVersion,
  );
}

export async function buildPluginUpdateVersionOutcome(
  params: PluginUpdateVersionOutcomeParams & { hasSpecOverride?: boolean },
  phase: "check" | "update" = "update",
  npmProbeVersion?: string,
): Promise<PluginUpdateOutcome> {
  const currentLabel = params.currentVersion ?? "unknown";
  const { record, result, currentVersion, nextVersion } = params;
  const nextCommit = record.source === "git" && "git" in result ? result.git.commit : undefined;
  const unchanged =
    record.gitCommit && nextCommit
      ? record.gitCommit === nextCommit
      : Boolean(currentVersion && nextVersion && currentVersion === nextVersion);
  const newerExactPinnedDefaultLine =
    phase === "check" && unchanged && params.record.source === "npm" && !params.hasSpecOverride
      ? await resolveNewerExactPinnedNpmDefaultLine({
          currentVersion: params.currentVersion,
          recordedSpec: params.record.spec,
          probeNpmVersion: npmProbeVersion,
          updateChannel: params.updateChannel,
          timeoutMs: params.timeoutMs,
        })
      : undefined;
  const newerExactPinnedNoxHubDefaultLine =
    unchanged &&
    params.record.source === "noxhub" &&
    params.checkNewerExactPinnedNoxHubDefaultLine
      ? await resolveNewerExactPinnedNoxHubDefaultLine({
          currentVersion: params.currentVersion,
          recordedSpec: params.record.spec,
          probeNoxHubVersion: params.nextVersion,
          baseUrl: params.record.noxhubUrl,
          updateChannel: params.updateChannel,
          timeoutMs: params.timeoutMs,
        })
      : undefined;

  const newer = newerExactPinnedDefaultLine ?? newerExactPinnedNoxHubDefaultLine;
  let message: string;
  if (!unchanged) {
    const downgrade = isPackageVersionDowngrade(params.currentVersion, params.nextVersion);
    const verb =
      phase === "check"
        ? `Would ${downgrade ? "downgrade" : "update"}`
        : downgrade
          ? "Downgraded"
          : "Updated";
    message = `${verb} ${params.pluginId}: ${currentLabel} -> ${params.nextVersion ?? "unknown"}.`;
  } else if (newer && params.record.spec) {
    const formatPinned = newerExactPinnedDefaultLine
      ? formatNewerExactPinnedNpmDefaultLineMessage
      : formatNewerExactPinnedNoxHubDefaultLineMessage;
    message = formatPinned({
      pluginId: params.pluginId,
      recordedSpec: params.record.spec,
      currentVersion: currentLabel,
      newer,
    });
  } else {
    message =
      phase === "check"
        ? `${params.pluginId} is up to date (${currentLabel}).`
        : `${params.pluginId} already at ${currentLabel}.`;
  }
  return {
    pluginId: params.pluginId,
    status: unchanged ? "unchanged" : "updated",
    currentVersion: params.currentVersion,
    nextVersion: newer?.version ?? params.nextVersion,
    message: message + params.channelFallbackSuffix,
  };
}

export async function runPluginUpdateAttempt(params: {
  pluginId: string;
  record: UpdatablePluginInstallRecord;
  config: NoxilConfig;
  dryRun: boolean;
  effectiveSpec?: string;
  npmMetadata?: Parameters<typeof installPluginFromNpmSpec>[0]["npmMetadata"];
  extensionsDir?: string;
  timeoutMs?: number;
  workTimeoutMs?: number | null;
  onInstallPolicyWarning?: InstallSafetyOverrides["onInstallPolicyWarning"];
  onBeforePluginArtifactCommit?: PluginInstallArtifactConsentHandler;
  expectedIntegrity?: string;
  retainInstalled?: Parameters<typeof installPluginFromNoxHub>[0]["retainInstalled"];
  noxhubSpecs?: PluginUpdateSpecPlan;
  officialNpmFallback?: { installSpec: string; recordSpec: string; expectedIntegrity?: string };
  trustedSourceLinkedOfficialInstall: boolean;
  expectedReplacementPluginId?: string;
  onNpmInstall: () => void;
  logger: PluginUpdateLogger;
  onIntegrityDrift?: (params: PluginUpdateIntegrityDriftParams) => boolean | Promise<boolean>;
}): Promise<PluginUpdateAttemptResult> {
  const dryRunOption = params.dryRun ? { dryRun: true } : {};
  const commonInstallOptions = copyPluginInstallTransactionRequest(params, {
    config: params.config,
    mode: "update" as const,
    extensionsDir: params.extensionsDir,
    timeoutMs: params.timeoutMs,
    workTimeoutMs: params.workTimeoutMs,
    ...dryRunOption,
    onInstallPolicyWarning: params.onInstallPolicyWarning,
    onBeforePluginArtifactCommit: params.onBeforePluginArtifactCommit,
    expectedPluginId: params.pluginId,
    logger: params.logger,
  });
  if (params.record.source === "npm" && !params.dryRun) {
    params.onNpmInstall();
  }
  const noxhubFallbackSpec = params.noxhubSpecs?.fallbackSpec;
  let activeNoxHubInstallSpec = params.effectiveSpec;
  let channelFallbackSuffix = "";
  const result: PluginUpdateInstallResult =
    params.record.source === "npm"
      ? await installPluginFromNpmSpec({
          spec: params.effectiveSpec!,
          npmMetadata: params.npmMetadata,
          ...commonInstallOptions,
          trustedSourceLinkedOfficialInstall: params.trustedSourceLinkedOfficialInstall,
          expectedReplacementPluginId: params.expectedReplacementPluginId,
          expectedIntegrity: params.expectedIntegrity,
          onIntegrityDrift: async (drift) => {
            const payload: PluginUpdateIntegrityDriftParams = {
              pluginId: params.pluginId,
              spec: drift.spec,
              expectedIntegrity: drift.expectedIntegrity,
              actualIntegrity: drift.actualIntegrity,
              resolvedSpec: drift.resolution.resolvedSpec,
              resolvedVersion: drift.resolution.version,
              dryRun: params.dryRun,
            };
            if (params.onIntegrityDrift) {
              return await params.onIntegrityDrift(payload);
            }
            params.logger.warn?.(
              `Integrity drift for "${params.pluginId}" (${payload.resolvedSpec ?? payload.spec}): expected ${payload.expectedIntegrity}, got ${payload.actualIntegrity}`,
            );
            return false;
          },
        })
      : params.record.source === "noxhub"
        ? await installWithChannelFallback({
            installSpec: params.effectiveSpec ?? `noxhub:${params.record.noxhubPackage!}`,
            fallbackSpec: noxhubFallbackSpec,
            install: (spec) =>
              installPluginFromNoxHub({
                spec,
                baseUrl: params.record.noxhubUrl,
                retainInstalled: params.retainInstalled,
                ...commonInstallOptions,
              }),
            isRetryable: (attempt) => !attempt.ok && isUnavailableNoxHubTarget(attempt),
            onFallback: () => {
              const channel = params.noxhubSpecs?.minimumStableVersion ? "stable" : "beta";
              channelFallbackSuffix = formatChannelFallbackOutcomeSuffix({
                fallbackLabel: params.noxhubSpecs?.fallbackLabel ?? params.effectiveSpec,
                fallbackSpec: noxhubFallbackSpec,
                verb: params.dryRun ? "would use" : "used",
                channel,
              });
              params.logger.info?.(
                `Plugin "${params.pluginId}" has no ${channel} NoxHub release for ${params.noxhubSpecs?.fallbackLabel ?? params.effectiveSpec}; using ${noxhubFallbackSpec} instead. Core update can still complete.`,
              );
              activeNoxHubInstallSpec = noxhubFallbackSpec;
            },
          })
        : params.record.source === "git"
          ? await installPluginFromGitSpec({
              spec: params.effectiveSpec!,
              ...commonInstallOptions,
            })
          : await installPluginFromMarketplace({
              marketplace: params.record.marketplaceSource!,
              plugin: params.record.marketplacePlugin!,
              ...commonInstallOptions,
            });

  const attempt: PluginUpdateAttemptResult = {
    kind: "result",
    result,
    activeNoxHubInstallSpec,
    channelFallbackSuffix,
  };
  const fallback = params.officialNpmFallback;
  if (params.record.source !== "noxhub" || !fallback || !activeNoxHubInstallSpec) {
    return attempt;
  }
  const selected = await installWithSourceFallback<PluginUpdateAttemptResult>({
    sources: [
      { source: "noxhub", spec: activeNoxHubInstallSpec },
      { source: "npm", spec: fallback.installSpec },
    ],
    install: async (source) => {
      if (source.source === "noxhub") {
        return attempt;
      }
      const npmAttempt = await runPluginUpdateAttempt(
        copyPluginInstallTransactionRequest(params, {
          ...params,
          record: { source: "npm", spec: fallback.recordSpec },
          effectiveSpec: fallback.installSpec,
          npmMetadata: undefined,
          expectedIntegrity: fallback.expectedIntegrity,
          trustedSourceLinkedOfficialInstall: true,
          officialNpmFallback: undefined,
        }),
      );
      return { ...npmAttempt, npmFallbackSpec: fallback.recordSpec, channelFallbackSuffix };
    },
    result: (entry) => entry.result,
    onFallback: (message) => {
      channelFallbackSuffix += ` ${message}`;
      params.logger.warn?.(message);
    },
  });
  return selected.attempt;
}
