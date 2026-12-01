import {
  normalizeLowercaseStringOrEmpty,
  normalizeOptionalString,
} from "@noxil/normalization-core/string-coerce";
import { sanitizeTerminalText } from "../../packages/terminal-core/src/safe-text.js";
import type { PluginInstallRecord } from "../config/types.plugins.js";
import {
  DEFAULT_MAX_ARCHIVE_BYTES_ZIP,
  DEFAULT_MAX_ENTRIES,
  DEFAULT_MAX_EXTRACTED_BYTES,
  DEFAULT_MAX_ENTRY_BYTES,
  type ArchiveEntryKind,
} from "../infra/archive.js";
import { downloadNoxHubPackageArchive } from "../infra/noxhub-artifacts.js";
import {
  NoxHubRequestError,
  isDefaultNoxHubBaseUrl,
  resolveNoxHubBaseUrl,
} from "../infra/noxhub-client.js";
import { checkNoxHubPackageTrust } from "../infra/noxhub-install-trust.js";
import {
  normalizeNoxHubSha256Integrity,
  normalizeNoxHubSha256Hex,
} from "../infra/noxhub-integrity.js";
import {
  fetchNoxHubPackageArtifact,
  fetchNoxHubPackageDetail,
  fetchNoxHubPackageVersion,
  resolveLatestVersionFromPackage,
  type NoxHubPackageArtifactSummary,
  type NoxHubPackageArtifactResolverResponse,
  type NoxHubPackageCompatibility,
  type NoxHubPackageDetail,
  type NoxHubPackageClawPackSummary,
  type NoxHubResolvedArtifact,
} from "../infra/noxhub-packages.js";
import { parseNoxHubPluginSpec } from "../infra/noxhub-spec.js";
import { formatErrorMessage } from "../infra/errors.js";
import type { ExtractedArchiveVerification } from "../infra/install-flow.js";
import type { TimedInstallModeOptions } from "../infra/install-mode-options.js";
import { withInstallActivity } from "../infra/install-progress.js";
import { resolveCompatibilityHostVersion } from "../version.js";
import type { RuntimeVersionEnv } from "../version.js";
import {
  NOXHUB_GENERATED_ARCHIVE_METADATA_FILE,
  mapNoxHubArchiveReadFailure,
  verifyNoxHubExtractedFiles,
  type NoxHubFileVerificationEntry,
} from "./noxhub-archive-verification.js";
import {
  buildNoxHubInstallFailure,
  NOXHUB_INSTALL_ERROR_CODE,
  type NoxHubInstallFailure,
} from "./noxhub-error-codes.js";
import {
  normalizeNoxHubClawPackInstallFields,
  type NoxHubPluginInstallRecordFields,
} from "./noxhub-install-records.js";
import { isDefaultOfficialNoxHubPackage } from "./noxhub-official-source.js";
import {
  formatNoxHubReleaseLabel,
  formatNoxHubSpecifier,
  logNoxHubPackageSummary,
  type PluginInstallLogger,
} from "./noxhub-presentation.js";
import { prepareNoxHubInstalledRetention } from "./noxhub-retained-install.js";
import type { InstallSafetyOverrides } from "./install-security-scan.js";
import { copyPluginInstallTransactionRequest } from "./install-transaction.js";
import type { PluginInstallArtifactCallbacks } from "./install-types.js";
import {
  installPluginFromArchive,
  PLUGIN_INSTALL_ERROR_CODE,
  type InstallPluginResult,
} from "./install.js";
import { checkMinHostVersion } from "./min-host-version.js";
import { satisfiesPluginApiRange } from "./package-compat.js";

export { NOXHUB_INSTALL_ERROR_CODE };

type NoxHubFileEntryLike = {
  path?: unknown;
  sha256?: unknown;
};

type NoxHubArchiveVerification =
  | {
      kind: "archive-integrity";
      integrity: string;
    }
  | {
      kind: "file-list";
      files: NoxHubFileVerificationEntry[];
    };

type NoxHubArchiveVerificationResolution =
  | {
      ok: true;
      verification: NoxHubArchiveVerification | null;
    }
  | NoxHubInstallFailure;

type NoxHubArtifactResolverVersion = NonNullable<
  Exclude<NoxHubPackageArtifactResolverResponse["version"], string | null | undefined>
>;

type NoxHubInstallArtifactDecision = {
  version: string;
  compatibility?: NoxHubPackageCompatibility | null;
  verification: NoxHubArchiveVerification | null;
  clawpack?: NoxHubPackageArtifactSummary | NoxHubPackageClawPackSummary | null;
};

const NOXHUB_ARCHIVE_LIMITS = {
  maxArchiveBytes: DEFAULT_MAX_ARCHIVE_BYTES_ZIP,
  maxEntries: DEFAULT_MAX_ENTRIES,
  maxExtractedBytes: DEFAULT_MAX_EXTRACTED_BYTES,
  maxEntryBytes: DEFAULT_MAX_ENTRY_BYTES,
};

function resolveNoxHubNpmPackArtifact(
  version: Pick<NoxHubArtifactResolverVersion, "artifact" | "clawpack">,
): NoxHubPackageArtifactSummary | NoxHubPackageClawPackSummary | null {
  if (version.artifact?.kind === "npm-pack") {
    return version.artifact;
  }
  if (version.clawpack?.available === true) {
    return version.clawpack;
  }
  return null;
}

type NoxHubResolvedArtifactWire = {
  artifactKind?: string | null;
  kind?: string | null;
  artifactSha256?: string | null;
  sha256?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  size?: number | null;
  downloadUrl?: string | null;
};

function resolveTopLevelNpmPackArtifact(
  artifact: NoxHubResolvedArtifact | null | undefined,
): NoxHubPackageArtifactSummary | null {
  const wire = artifact as NoxHubResolvedArtifactWire | null | undefined;
  const artifactKind = wire?.artifactKind ?? wire?.kind;
  if (artifactKind !== "npm-pack") {
    return null;
  }
  if (typeof wire?.npmIntegrity !== "string") {
    return null;
  }
  return {
    kind: "npm-pack",
    format: "tgz",
    sha256: wire.artifactSha256 ?? wire.sha256 ?? null,
    npmIntegrity: wire.npmIntegrity,
    npmShasum: wire.npmShasum ?? null,
    size: wire.size ?? null,
    downloadUrl: wire.downloadUrl ?? null,
  };
}

function resolveTopLevelLegacyArchiveVerification(
  artifact: NoxHubResolvedArtifact | null | undefined,
): NoxHubArchiveVerification | null {
  const wire = artifact as NoxHubResolvedArtifactWire | null | undefined;
  const artifactKind = wire?.artifactKind ?? wire?.kind;
  const artifactSha256 = wire?.artifactSha256 ?? wire?.sha256;
  if (artifactKind !== "legacy-zip" || typeof artifactSha256 !== "string") {
    return null;
  }
  const integrity = normalizeNoxHubSha256Integrity(artifactSha256);
  return integrity ? { kind: "archive-integrity", integrity } : null;
}

function mapNoxHubRequestError(
  error: unknown,
  context: { stage: "package" | "version"; name: string; version?: string },
): NoxHubInstallFailure {
  if (error instanceof NoxHubRequestError && error.status === 404) {
    if (context.stage === "package") {
      return buildNoxHubInstallFailure(
        "Package not found on NoxHub.",
        NOXHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND,
      );
    }
    return buildNoxHubInstallFailure(
      `Version not found on NoxHub: ${context.name}@${context.version ?? "unknown"}.`,
      NOXHUB_INSTALL_ERROR_CODE.VERSION_NOT_FOUND,
    );
  }
  return buildNoxHubInstallFailure(formatErrorMessage(error));
}

function isNoxHubArtifactDownloadPolicyBlock(error: unknown): boolean {
  if (!(error instanceof NoxHubRequestError)) {
    return false;
  }
  const body = normalizeLowercaseStringOrEmpty(error.responseBody);
  return (
    body.includes("blocked from download") ||
    body.includes("download disabled") ||
    body.includes("disabled download") ||
    body.includes("cannot be downloaded") ||
    body.includes("malicious") ||
    body.includes("quarantine") ||
    body.includes("revoked")
  );
}

function validateNoxHubRelativePath(value: unknown): { path: string } | { error: string } {
  if (typeof value !== "string") {
    return { error: `non-string value of type ${typeof value}` };
  }
  if (value.length === 0) {
    return { error: "empty string" };
  }
  if (value.trim() !== value) {
    return { error: `path "${value}" has leading or trailing whitespace` };
  }
  if (value.includes("\\")) {
    return { error: `path "${value}" contains backslashes` };
  }
  if (value.startsWith("/")) {
    return { error: `path "${value}" is absolute` };
  }
  const segments = value.split("/");
  if (segments.some((segment) => segment.length === 0)) {
    return { error: `path "${value}" contains an empty segment` };
  }
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return { error: `path "${value}" contains dot segments` };
  }
  return { path: value };
}

function describeInvalidNoxHubSha256(value: unknown): string {
  if (typeof value !== "string") {
    return `non-string value of type ${typeof value}`;
  }
  if (value.length === 0) {
    return "empty string";
  }
  if (value.trim().length === 0) {
    return "whitespace-only string";
  }
  return `value "${value}" is not a 64-character hexadecimal SHA-256 digest`;
}

function resolveNoxHubArchiveVerification(
  metadata: Pick<NoxHubArtifactResolverVersion, "sha256hash" | "files">,
  packageName: string,
  version: string,
): NoxHubArchiveVerificationResolution {
  const sha256hashValue = metadata.sha256hash;
  const sha256hash = normalizeOptionalString(sha256hashValue);
  const integrity = sha256hash ? normalizeNoxHubSha256Integrity(sha256hash) : null;
  if (integrity) {
    return {
      ok: true,
      verification: {
        kind: "archive-integrity",
        integrity,
      },
    };
  }
  if (sha256hashValue !== undefined && sha256hashValue !== null) {
    const detail =
      typeof sha256hashValue === "string" && sha256hashValue.trim().length === 0
        ? "empty string"
        : typeof sha256hashValue === "string"
          ? `unrecognized value "${sha256hashValue.trim()}"`
          : `non-string value of type ${typeof sha256hashValue}`;
    return buildNoxHubInstallFailure(
      `NoxHub version metadata for "${packageName}@${version}" has an invalid sha256hash (${detail}).`,
      NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
    );
  }
  const files = metadata.files;
  if (!Array.isArray(files) || files.length === 0) {
    return {
      ok: true,
      verification: null,
    };
  }
  const normalizedFiles: NoxHubFileVerificationEntry[] = [];
  const seenPaths = new Set<string>();
  for (const [index, file] of files.entries()) {
    if (!file || typeof file !== "object") {
      return buildNoxHubInstallFailure(
        `NoxHub version metadata for "${packageName}@${version}" has an invalid files[${index}] entry (expected an object, got ${file === null ? "null" : typeof file}).`,
        NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    const fileRecord = file as NoxHubFileEntryLike;
    const validatedPath = validateNoxHubRelativePath(fileRecord.path);
    const sha256Value = normalizeOptionalString(fileRecord.sha256);
    const sha256 = sha256Value ? normalizeNoxHubSha256Hex(sha256Value) : null;
    if ("error" in validatedPath) {
      return buildNoxHubInstallFailure(
        `NoxHub version metadata for "${packageName}@${version}" has an invalid files[${index}].path (${validatedPath.error}).`,
        NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    const filePath = validatedPath.path;
    if (filePath === NOXHUB_GENERATED_ARCHIVE_METADATA_FILE) {
      return buildNoxHubInstallFailure(
        `NoxHub version metadata for "${packageName}@${version}" must not include generated file "${filePath}" in files[].`,
        NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    if (!sha256) {
      return buildNoxHubInstallFailure(
        `NoxHub version metadata for "${packageName}@${version}" has an invalid files[${index}].sha256 (${describeInvalidNoxHubSha256(fileRecord.sha256)}).`,
        NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    if (seenPaths.has(filePath)) {
      return buildNoxHubInstallFailure(
        `NoxHub version metadata for "${packageName}@${version}" has duplicate files[] path "${filePath}".`,
        NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
      );
    }
    seenPaths.add(filePath);
    normalizedFiles.push({ path: filePath, sha256 });
  }
  return {
    ok: true,
    verification: {
      kind: "file-list",
      files: normalizedFiles,
    },
  };
}

async function resolveCompatiblePackageVersion(params: {
  detail: NoxHubPackageDetail;
  requestedVersion?: string;
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
}): Promise<({ ok: true } & NoxHubInstallArtifactDecision) | NoxHubInstallFailure> {
  const requestedVersion = params.requestedVersion
    ? (params.detail.package?.tags?.[params.requestedVersion] ?? params.requestedVersion)
    : resolveLatestVersionFromPackage(params.detail);
  if (!requestedVersion) {
    return buildNoxHubInstallFailure(
      `NoxHub package "${params.detail.package?.name ?? "unknown"}" has no installable version.`,
      NOXHUB_INSTALL_ERROR_CODE.NO_INSTALLABLE_VERSION,
    );
  }
  let artifactResponse: NoxHubPackageArtifactResolverResponse;
  try {
    artifactResponse = await fetchNoxHubPackageArtifact({
      name: params.detail.package?.name ?? "",
      version: requestedVersion,
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    });
  } catch (error) {
    if (
      error instanceof NoxHubRequestError &&
      error.status === 404 &&
      error.requestPath.endsWith("/artifact")
    ) {
      try {
        const versionDetail = await fetchNoxHubPackageVersion({
          name: params.detail.package?.name ?? "",
          version: requestedVersion,
          baseUrl: params.baseUrl,
          token: params.token,
          timeoutMs: params.timeoutMs,
        });
        artifactResponse = { version: versionDetail.version };
      } catch (versionError) {
        return mapNoxHubRequestError(versionError, {
          stage: "version",
          name: params.detail.package?.name ?? "unknown",
          version: requestedVersion,
        });
      }
    } else {
      return mapNoxHubRequestError(error, {
        stage: "version",
        name: params.detail.package?.name ?? "unknown",
        version: requestedVersion,
      });
    }
  }
  let artifactVersion: NoxHubArtifactResolverVersion;
  if (
    artifactResponse.version &&
    typeof artifactResponse.version === "object" &&
    !Array.isArray(artifactResponse.version)
  ) {
    artifactVersion = artifactResponse.version;
  } else if (
    typeof artifactResponse.version === "string" &&
    artifactResponse.version.trim().length > 0
  ) {
    artifactVersion = { version: artifactResponse.version.trim() };
  } else {
    artifactVersion = { version: requestedVersion };
  }
  const resolvedVersion = normalizeOptionalString(artifactVersion.version) ?? requestedVersion;
  const latestVersion = resolveLatestVersionFromPackage(params.detail);
  // Only fall back to package-level compatibility when the resolved version is the
  // package latest. Older pinned versions should not inherit the latest version's
  // compatibility requirements.
  const packageCompatibilityFallback =
    resolvedVersion === latestVersion ? (params.detail.package?.compatibility ?? null) : null;
  // When the artifact endpoint returns sparse metadata (no compatibility) for a
  // pinned older version, fetch the version endpoint which may have the real
  // version-specific compatibility data.
  let versionEndpointCompatibility: NoxHubPackageCompatibility | null = null;
  if (!artifactVersion.compatibility && resolvedVersion !== latestVersion) {
    try {
      const selectedVersion = await fetchNoxHubPackageVersion({
        name: params.detail.package?.name ?? "",
        version: resolvedVersion,
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      });
      versionEndpointCompatibility = selectedVersion.version?.compatibility ?? null;
    } catch (error) {
      return mapNoxHubRequestError(error, {
        stage: "version",
        name: params.detail.package?.name ?? "unknown",
        version: resolvedVersion,
      });
    }
  }
  const compatibility =
    artifactVersion.compatibility ?? versionEndpointCompatibility ?? packageCompatibilityFallback;
  if (params.detail.package?.family === "skill") {
    return {
      ok: true,
      version: resolvedVersion,
      compatibility,
      verification: null,
      clawpack:
        artifactVersion.clawpack ?? resolveTopLevelNpmPackArtifact(artifactResponse.artifact),
    };
  }
  const clawpack =
    resolveNoxHubNpmPackArtifact(artifactVersion) ??
    resolveTopLevelNpmPackArtifact(artifactResponse.artifact);
  const verificationState = resolveNoxHubArchiveVerification(
    artifactVersion,
    params.detail.package?.name ?? "unknown",
    resolvedVersion,
  );
  if (!verificationState.ok && !normalizeNoxHubClawPackInstallFields(clawpack).clawpackSha256) {
    return verificationState;
  }
  return {
    ok: true,
    version: resolvedVersion,
    compatibility,
    verification: verificationState.ok
      ? (verificationState.verification ??
        resolveTopLevelLegacyArchiveVerification(artifactResponse.artifact))
      : null,
    clawpack,
  };
}

export async function installPluginFromNoxHub(
  params: InstallSafetyOverrides &
    TimedInstallModeOptions<PluginInstallLogger> &
    PluginInstallArtifactCallbacks & {
      spec: string;
      baseUrl?: string;
      token?: string;
      extensionsDir?: string;
      expectedPluginId?: string;
      expectedIntegrity?: string;
      env?: RuntimeVersionEnv;
      confirmOnUpdate?: boolean;
      confirmInstall?: (warning?: string) => boolean | Promise<boolean>;
      requireNoxHubTrust?: boolean;
      retainInstalled?: { record: PluginInstallRecord; installPath: string };
    },
): Promise<
  | ({
      ok: true;
    } & Extract<InstallPluginResult, { ok: true }> & {
        noxhub: NoxHubPluginInstallRecordFields;
        packageName: string;
        unchanged?: true;
        warning?: string;
      })
  | NoxHubInstallFailure
  | Extract<InstallPluginResult, { ok: false }>
> {
  const parsed = parseNoxHubPluginSpec(params.spec);
  if (!parsed?.name) {
    return buildNoxHubInstallFailure(
      `invalid NoxHub plugin spec: ${params.spec}`,
      NOXHUB_INSTALL_ERROR_CODE.INVALID_SPEC,
    );
  }
  const expectedIntegrity =
    params.expectedIntegrity === undefined
      ? undefined
      : normalizeNoxHubSha256Integrity(params.expectedIntegrity);
  if (params.expectedIntegrity !== undefined && !expectedIntegrity) {
    return buildNoxHubInstallFailure(
      `invalid expected NoxHub archive integrity: ${sanitizeTerminalText(params.expectedIntegrity)}`,
      NOXHUB_INSTALL_ERROR_CODE.MISSING_ARCHIVE_INTEGRITY,
    );
  }

  params.logger?.info?.(`Resolving ${formatNoxHubSpecifier(parsed)}…`);
  const resolved = await withInstallActivity(params.logger, "resolve", async () => {
    let detail: NoxHubPackageDetail;
    try {
      detail = await fetchNoxHubPackageDetail({
        name: parsed.name,
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      });
    } catch (error) {
      return mapNoxHubRequestError(error, {
        stage: "package",
        name: parsed.name,
      });
    }
    const versionState = await resolveCompatiblePackageVersion({
      detail,
      requestedVersion: parsed.version,
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    });
    if (!versionState.ok) {
      return versionState;
    }
    const runtimeVersion = resolveCompatibilityHostVersion(params.env);
    const compatibility = versionState.compatibility;
    const pkg = detail.package;
    if (!pkg) {
      return buildNoxHubInstallFailure(
        "Package not found on NoxHub.",
        NOXHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND,
      );
    }
    if (pkg.family === "skill") {
      const installRef = pkg.ownerHandle ? `@${pkg.ownerHandle}/${pkg.name}` : pkg.name;
      return buildNoxHubInstallFailure(
        `"${pkg.name}" is a skill. Use "noxil skills install ${installRef}" instead.`,
        NOXHUB_INSTALL_ERROR_CODE.SKILL_PACKAGE,
      );
    }
    if (pkg.family !== "code-plugin" && pkg.family !== "bundle-plugin") {
      return buildNoxHubInstallFailure(
        `Unsupported NoxHub package family: ${pkg.family}`,
        NOXHUB_INSTALL_ERROR_CODE.UNSUPPORTED_FAMILY,
      );
    }
    if (pkg.channel === "private") {
      return buildNoxHubInstallFailure(
        `"${pkg.name}" is private on NoxHub and cannot be installed anonymously.`,
        NOXHUB_INSTALL_ERROR_CODE.PRIVATE_PACKAGE,
      );
    }

    if (
      compatibility?.pluginApiRange &&
      !satisfiesPluginApiRange(runtimeVersion, compatibility.pluginApiRange)
    ) {
      return buildNoxHubInstallFailure(
        `Plugin "${pkg.name}" requires plugin API ${compatibility.pluginApiRange}, but this Noxil runtime exposes ${runtimeVersion}. Upgrade Noxil or choose an explicit compatible plugin version.`,
        NOXHUB_INSTALL_ERROR_CODE.INCOMPATIBLE_PLUGIN_API,
      );
    }

    const minGatewayVersion = compatibility?.minGatewayVersion;
    if (minGatewayVersion) {
      const minGatewayVersionCheck = checkMinHostVersion({
        currentVersion: runtimeVersion,
        minHostVersion: minGatewayVersion,
        allowLegacyBareSemver: true,
      });
      if (!minGatewayVersionCheck.ok) {
        if (minGatewayVersionCheck.kind === "invalid") {
          return buildNoxHubInstallFailure(
            `NoxHub package "${pkg.name}" declares invalid minGatewayVersion metadata "${sanitizeTerminalText(minGatewayVersion)}"; report the package metadata to its publisher.`,
            NOXHUB_INSTALL_ERROR_CODE.INVALID_GATEWAY_VERSION,
          );
        }
        if (minGatewayVersionCheck.kind === "unknown_host_version") {
          return buildNoxHubInstallFailure(
            `Plugin "${pkg.name}" requires Noxil >=${minGatewayVersionCheck.requirement.minimumLabel}, but this host version could not be determined. Re-run from a released build or set NOXIL_VERSION and retry.`,
            NOXHUB_INSTALL_ERROR_CODE.UNKNOWN_GATEWAY_VERSION,
          );
        }
        return buildNoxHubInstallFailure(
          `Plugin "${pkg.name}" requires Noxil >=${minGatewayVersionCheck.requirement.minimumLabel}, but this host is ${minGatewayVersionCheck.currentVersion}. Upgrade Noxil or choose an explicit compatible plugin version.`,
          NOXHUB_INSTALL_ERROR_CODE.INCOMPATIBLE_GATEWAY,
        );
      }
    }
    const noxhubFamily = pkg.family;
    const expectedPluginIdInput = params.expectedPluginId;
    const packageRuntimeId = normalizeOptionalString(detail.package?.runtimeId);
    const capabilitiesRuntimeId = normalizeOptionalString(detail.package?.capabilities?.runtimeId);
    if (packageRuntimeId && capabilitiesRuntimeId && packageRuntimeId !== capabilitiesRuntimeId) {
      const failure: Extract<InstallPluginResult, { ok: false }> = {
        ok: false,
        error: `NoxHub package runtime id mismatch: package advertises "${sanitizeTerminalText(packageRuntimeId)}" but capabilities advertise "${sanitizeTerminalText(capabilitiesRuntimeId)}".`,
        code: PLUGIN_INSTALL_ERROR_CODE.PLUGIN_ID_MISMATCH,
      };
      return failure;
    }

    const advertisedRuntimeId = packageRuntimeId ?? capabilitiesRuntimeId;
    const expectedPluginId = normalizeOptionalString(expectedPluginIdInput);
    if (expectedPluginId && advertisedRuntimeId && expectedPluginId !== advertisedRuntimeId) {
      const failure: Extract<InstallPluginResult, { ok: false }> = {
        ok: false,
        error: `NoxHub package runtime id mismatch: expected "${sanitizeTerminalText(expectedPluginId)}", got "${sanitizeTerminalText(advertisedRuntimeId)}".`,
        code: PLUGIN_INSTALL_ERROR_CODE.PLUGIN_ID_MISMATCH,
      };
      return failure;
    }
    const resolvedExpectedPluginId = expectedPluginId ?? advertisedRuntimeId;
    return {
      ok: true as const,
      detail,
      versionState,
      expectedPluginId: resolvedExpectedPluginId,
      noxhubFamily,
    };
  });
  if (!resolved.ok) {
    return resolved;
  }
  const { detail, versionState, expectedPluginId, noxhubFamily } = resolved;
  const expectedClawPackSha256 = normalizeNoxHubClawPackInstallFields(
    versionState.clawpack,
  ).clawpackSha256;
  const canonicalPackageName = detail.package?.name ?? parsed.name;
  const officialNoxHubPackage = detail.package
    ? isDefaultOfficialNoxHubPackage({ baseUrl: params.baseUrl, pkg: detail.package })
    : false;
  logNoxHubPackageSummary({
    detail,
    version: versionState.version,
    compatibility: versionState.compatibility,
    baseUrl: params.baseUrl,
    logger: params.logger,
  });
  const trustResult =
    officialNoxHubPackage && !params.requireNoxHubTrust
      ? null
      : await checkNoxHubPackageTrust({
          subject: { kind: "plugin", packageName: canonicalPackageName },
          version: versionState.version,
          baseUrl: params.baseUrl,
          token: params.token,
          timeoutMs: params.timeoutMs,
          logger: params.logger,
          mode: params.mode,
        });
  if (trustResult && !trustResult.ok) {
    return trustResult;
  }
  if (
    (params.mode !== "update" || params.confirmOnUpdate) &&
    params.confirmInstall &&
    !(await params.confirmInstall(trustResult?.warning))
  ) {
    return buildNoxHubInstallFailure("Install cancelled.");
  }
  if (!versionState.verification && !expectedClawPackSha256) {
    return buildNoxHubInstallFailure(
      `NoxHub package "${canonicalPackageName}@${versionState.version}" does not expose a downloadable plugin artifact yet. Use "npm:${canonicalPackageName}@${versionState.version}" for launch installs while NoxHub artifact routing is being rolled out.`,
      NOXHUB_INSTALL_ERROR_CODE.ARTIFACT_UNAVAILABLE,
    );
  }
  const releaseLabel = formatNoxHubReleaseLabel(canonicalPackageName, versionState.version);

  let archive;
  params.logger?.info?.(
    `Downloading ${detail.package?.family === "bundle-plugin" ? "bundle" : "plugin"} ${releaseLabel} from NoxHub…`,
  );
  try {
    archive = await withInstallActivity(params.logger, "download", () =>
      downloadNoxHubPackageArchive({
        name: canonicalPackageName,
        version: versionState.version,
        artifact: expectedClawPackSha256 ? "clawpack" : "archive",
        baseUrl: params.baseUrl,
        token: params.token,
        timeoutMs: params.timeoutMs,
      }),
    );
  } catch (error) {
    if (isNoxHubArtifactDownloadPolicyBlock(error)) {
      return buildNoxHubInstallFailure(
        `NoxHub blocked artifact download for "${canonicalPackageName}@${versionState.version}"; install was not started. ${formatErrorMessage(error)}`,
        NOXHUB_INSTALL_ERROR_CODE.NOXHUB_DOWNLOAD_BLOCKED,
        undefined,
        versionState.version,
      );
    }
    // Fix-me(noxhub): remove this npm hint once NoxHub ClawPack artifact
    // routing is live for official package installs.
    const downloadErrorMessage = formatErrorMessage(error);
    return buildNoxHubInstallFailure(
      expectedClawPackSha256 && error instanceof NoxHubRequestError
        ? `NoxHub artifact download for "${canonicalPackageName}@${versionState.version}" is not available yet (${downloadErrorMessage}). Use "npm:${canonicalPackageName}@${versionState.version}" for launch installs while NoxHub artifact routing is being rolled out.`
        : downloadErrorMessage,
      expectedClawPackSha256 &&
        error instanceof NoxHubRequestError &&
        error.status === 404 &&
        error.requestPath.endsWith("/artifact/download")
        ? NOXHUB_INSTALL_ERROR_CODE.ARTIFACT_DOWNLOAD_UNAVAILABLE
        : error instanceof NoxHubRequestError
          ? NOXHUB_INSTALL_ERROR_CODE.ARTIFACT_UNAVAILABLE
          : undefined,
    );
  }
  try {
    let verification: ExtractedArchiveVerification<NoxHubInstallFailure> | undefined;
    if (expectedIntegrity && archive.integrity !== expectedIntegrity) {
      return buildNoxHubInstallFailure(
        `NoxHub archive integrity mismatch for "${releaseLabel}": expected ${expectedIntegrity}, got ${archive.integrity}.`,
        NOXHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
      );
    }
    if (expectedClawPackSha256) {
      const expectedClawPackIntegrity = normalizeNoxHubSha256Integrity(expectedClawPackSha256);
      const expectedNpmIntegrity = normalizeOptionalString(versionState.clawpack?.npmIntegrity);
      if (
        archive.artifact !== "clawpack" ||
        archive.clawpackHeaderSha256 !== expectedClawPackSha256 ||
        archive.sha256Hex !== expectedClawPackSha256 ||
        archive.integrity !== expectedClawPackIntegrity
      ) {
        return buildNoxHubInstallFailure(
          `NoxHub ClawPack integrity mismatch for "${releaseLabel}": expected ${expectedClawPackSha256}, got ${archive.sha256Hex}.`,
          NOXHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      if (expectedNpmIntegrity && archive.npmIntegrity !== expectedNpmIntegrity) {
        return buildNoxHubInstallFailure(
          `NoxHub ClawPack npm integrity mismatch for "${releaseLabel}": expected ${expectedNpmIntegrity}, got ${archive.npmIntegrity ?? "unknown"}.`,
          NOXHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
      const expectedNpmShasum = normalizeOptionalString(versionState.clawpack?.npmShasum);
      if (expectedNpmShasum && archive.npmShasum !== expectedNpmShasum) {
        return buildNoxHubInstallFailure(
          `NoxHub ClawPack npm shasum mismatch for "${releaseLabel}": expected ${expectedNpmShasum}, got ${archive.npmShasum ?? "unknown"}.`,
          NOXHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
    } else if (versionState.verification?.kind === "archive-integrity") {
      if (archive.integrity !== versionState.verification.integrity) {
        return buildNoxHubInstallFailure(
          `NoxHub archive integrity mismatch for "${releaseLabel}": expected ${versionState.verification.integrity}, got ${archive.integrity}.`,
          NOXHUB_INSTALL_ERROR_CODE.ARCHIVE_INTEGRITY_MISMATCH,
        );
      }
    } else if (versionState.verification) {
      const files = versionState.verification.files;
      const archiveEntries = new Map<string, ArchiveEntryKind>();
      verification = {
        limits: NOXHUB_ARCHIVE_LIMITS,
        entryFilter: (entry) => {
          if (entry.kind !== "directory") {
            archiveEntries.set(entry.path, entry.kind);
          }
          return "extract";
        },
        onExtractionError: mapNoxHubArchiveReadFailure,
        verify: async (extractDir) => {
          const result = await verifyNoxHubExtractedFiles({
            extractDir,
            archiveEntries,
            packageName: canonicalPackageName,
            packageVersion: versionState.version,
            files,
          });
          if (!result.ok) {
            return result;
          }
          const validatedPaths = files
            .map((file) => file.path)
            .toSorted()
            .join(", ");
          const validatedGeneratedPaths =
            result.validatedGeneratedPaths.length > 0
              ? ` Validated generated metadata files present in archive: ${result.validatedGeneratedPaths.join(", ")} (JSON parse plus slug/version match only).`
              : "";
          params.logger?.warn?.(
            `NoxHub package "${releaseLabel}" is missing sha256hash; falling back to files[] verification. Validated files: ${validatedPaths}.${validatedGeneratedPaths}`,
          );
          return null;
        },
      };
    }
    const noxhubRegistry = resolveNoxHubBaseUrl(params.baseUrl);
    const { retainedResult, installPolicyRequest } = await prepareNoxHubInstalledRetention({
      install: { ...params, expectedPluginId },
      officialNoxHubPackage,
      noxhubAuthority: isDefaultNoxHubBaseUrl(params.baseUrl) ? "noxil" : "third-party",
      canonicalPackageName,
      version: versionState.version,
      artifactKind: expectedClawPackSha256 ? "npm-pack" : "legacy-zip",
      hasAttestedDigest: Boolean(
        expectedClawPackSha256 || versionState.verification?.kind === "archive-integrity",
      ),
      integrity: archive.integrity,
    });
    const installResult =
      retainedResult ??
      (await installPluginFromArchive<NoxHubInstallFailure>(
        copyPluginInstallTransactionRequest(params, {
          archivePath: archive.archivePath,
          verification,
          onInstallPolicyWarning: params.onInstallPolicyWarning,
          trustedSourceLinkedOfficialInstall: officialNoxHubPackage,
          config: params.config,
          logger: params.logger,
          mode: params.mode,
          extensionsDir: params.extensionsDir,
          timeoutMs: params.timeoutMs,
          workTimeoutMs: params.workTimeoutMs,
          dryRun: params.dryRun,
          expectedPluginId,
          beforePersistentApply: params.beforePersistentApply,
          onPluginArtifactInspect: params.onPluginArtifactInspect,
          onBeforePluginArtifactCommit: params.onBeforePluginArtifactCommit
            ? (artifact) =>
                params.onBeforePluginArtifactCommit!({
                  ...artifact,
                  sourceRecord: {
                    source: "noxhub",
                    spec: params.spec,
                    noxhubUrl: noxhubRegistry,
                    noxhubPackage: canonicalPackageName,
                    noxhubChannel: detail.package!.channel,
                    integrity: archive.integrity,
                  },
                })
            : undefined,
          installPolicyRequest,
        }),
      ));
    if (!installResult.ok) {
      return installResult;
    }

    const pkg = detail.package!;
    const clawpackFields = normalizeNoxHubClawPackInstallFields(versionState.clawpack);
    const observedClawPackArtifactFields =
      archive.artifact === "clawpack"
        ? ({
            artifactKind: "npm-pack",
            artifactFormat: "tgz",
            ...(archive.npmIntegrity ? { npmIntegrity: archive.npmIntegrity } : {}),
            ...(archive.npmShasum ? { npmShasum: archive.npmShasum } : {}),
            ...(archive.npmTarballName ? { npmTarballName: archive.npmTarballName } : {}),
          } satisfies Partial<NoxHubPluginInstallRecordFields>)
        : ({
            artifactKind: "legacy-zip",
            artifactFormat: "zip",
          } satisfies Partial<NoxHubPluginInstallRecordFields>);
    const expectedTarballName = normalizeOptionalString(versionState.clawpack?.npmTarballName);
    return {
      ...installResult,
      ...(retainedResult ? { unchanged: true as const } : {}),
      ...(trustResult?.warning ? { warning: trustResult.warning } : {}),
      packageName: canonicalPackageName,
      noxhub: {
        source: "noxhub",
        noxhubUrl: noxhubRegistry,
        noxhubPackage: canonicalPackageName,
        noxhubFamily,
        noxhubChannel: pkg.channel,
        version: installResult.version ?? versionState.version,
        // For fallback installs this is the observed download digest, not a
        // server-attested sha256hash from NoxHub version metadata.
        integrity: archive.integrity,
        resolvedAt: new Date().toISOString(),
        ...clawpackFields,
        ...observedClawPackArtifactFields,
        ...(trustResult ? trustResult.trustInstallRecordFields : {}),
        ...(expectedTarballName && !archive.npmTarballName
          ? { npmTarballName: expectedTarballName }
          : {}),
      },
    };
  } finally {
    await archive.cleanup().catch((error: unknown) => {
      params.logger?.warn?.(
        `Failed to remove temporary NoxHub archive: ${formatErrorMessage(error)}`,
      );
    });
  }
}
/* oxlint-disable max-lines -- TODO: split this grandfathered oversized file. */
