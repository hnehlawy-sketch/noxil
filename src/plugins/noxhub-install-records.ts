import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import type { PluginInstallRecord } from "../config/types.plugins.js";
import { normalizeNoxHubSha256Hex } from "../infra/noxhub-integrity.js";
import type {
  NoxHubPackageArtifactSummary,
  NoxHubPackageChannel,
  NoxHubPackageClawPackSummary,
} from "../infra/noxhub-packages.js";

/** Install record fields captured for NoxHub plugin installs. */
export type NoxHubPluginInstallRecordFields = {
  source: "noxhub";
  noxhubUrl: string;
  noxhubPackage: string;
  noxhubFamily: "code-plugin" | "bundle-plugin";
  noxhubChannel?: NoxHubPackageChannel;
  noxhubTrustDisposition?: "clean" | "review-recommended" | "review-required" | "blocked";
  noxhubTrustScanStatus?: string;
  noxhubTrustModerationState?: string;
  noxhubTrustReasons?: string[];
  noxhubTrustPending?: boolean;
  noxhubTrustStale?: boolean;
  noxhubTrustCheckedAt?: string;
  noxhubTrustAcknowledgedAt?: string;
  version?: string;
  integrity?: string;
  resolvedAt?: string;
  installedAt?: string;
  artifactKind?: "legacy-zip" | "npm-pack";
  artifactFormat?: "zip" | "tgz";
  npmIntegrity?: string;
  npmShasum?: string;
  npmTarballName?: string;
  clawpackSha256?: string;
  clawpackSpecVersion?: number;
  clawpackManifestSha256?: string;
  clawpackSize?: number;
};

export function normalizeNoxHubClawPackInstallFields(
  clawpack: NoxHubPackageArtifactSummary | NoxHubPackageClawPackSummary | null | undefined,
): Pick<
  NoxHubPluginInstallRecordFields,
  | "artifactKind"
  | "artifactFormat"
  | "npmIntegrity"
  | "npmShasum"
  | "npmTarballName"
  | "clawpackSha256"
  | "clawpackSpecVersion"
  | "clawpackManifestSha256"
  | "clawpackSize"
> {
  const isNpmPackArtifact =
    clawpack && "kind" in clawpack && normalizeOptionalString(clawpack.kind) === "npm-pack";
  const isLegacyClawPack = clawpack && "available" in clawpack && clawpack.available;
  if (!isNpmPackArtifact && !isLegacyClawPack) {
    return {};
  }

  const clawpackSha256 =
    typeof clawpack.sha256 === "string" ? normalizeNoxHubSha256Hex(clawpack.sha256) : null;
  const clawpackManifestSha256 =
    "manifestSha256" in clawpack && typeof clawpack.manifestSha256 === "string"
      ? normalizeNoxHubSha256Hex(clawpack.manifestSha256)
      : null;
  const clawpackSpecVersion =
    "specVersion" in clawpack &&
    typeof clawpack.specVersion === "number" &&
    Number.isSafeInteger(clawpack.specVersion) &&
    clawpack.specVersion >= 0
      ? clawpack.specVersion
      : undefined;
  const clawpackSize =
    typeof clawpack.size === "number" && Number.isSafeInteger(clawpack.size) && clawpack.size >= 0
      ? clawpack.size
      : undefined;
  const npmIntegrity = normalizeOptionalString(clawpack.npmIntegrity);
  const npmShasum = normalizeOptionalString(clawpack.npmShasum);
  const npmTarballName = normalizeOptionalString(clawpack.npmTarballName);
  return {
    artifactKind: "npm-pack",
    artifactFormat: "tgz",
    ...(npmIntegrity ? { npmIntegrity } : {}),
    ...(npmShasum ? { npmShasum } : {}),
    ...(npmTarballName ? { npmTarballName } : {}),
    ...(clawpackSha256 ? { clawpackSha256 } : {}),
    ...(clawpackSpecVersion !== undefined ? { clawpackSpecVersion } : {}),
    ...(clawpackManifestSha256 ? { clawpackManifestSha256 } : {}),
    ...(clawpackSize !== undefined ? { clawpackSize } : {}),
  };
}

/** Builds plugin install record fields from resolved NoxHub package metadata. */
export function buildNoxHubPluginInstallRecordFields(
  fields: NoxHubPluginInstallRecordFields,
): Pick<PluginInstallRecord, keyof NoxHubPluginInstallRecordFields> {
  return {
    source: "noxhub",
    noxhubUrl: fields.noxhubUrl,
    noxhubPackage: fields.noxhubPackage,
    noxhubFamily: fields.noxhubFamily,
    ...(fields.noxhubChannel ? { noxhubChannel: fields.noxhubChannel } : {}),
    ...(fields.noxhubTrustDisposition
      ? { noxhubTrustDisposition: fields.noxhubTrustDisposition }
      : {}),
    ...(fields.noxhubTrustScanStatus
      ? { noxhubTrustScanStatus: fields.noxhubTrustScanStatus }
      : {}),
    ...(fields.noxhubTrustModerationState
      ? { noxhubTrustModerationState: fields.noxhubTrustModerationState }
      : {}),
    ...(fields.noxhubTrustReasons ? { noxhubTrustReasons: fields.noxhubTrustReasons } : {}),
    ...(fields.noxhubTrustPending !== undefined
      ? { noxhubTrustPending: fields.noxhubTrustPending }
      : {}),
    ...(fields.noxhubTrustStale !== undefined
      ? { noxhubTrustStale: fields.noxhubTrustStale }
      : {}),
    ...(fields.noxhubTrustCheckedAt
      ? { noxhubTrustCheckedAt: fields.noxhubTrustCheckedAt }
      : {}),
    ...(fields.noxhubTrustAcknowledgedAt
      ? { noxhubTrustAcknowledgedAt: fields.noxhubTrustAcknowledgedAt }
      : {}),
    ...(fields.version ? { version: fields.version } : {}),
    ...(fields.integrity ? { integrity: fields.integrity } : {}),
    ...(fields.resolvedAt ? { resolvedAt: fields.resolvedAt } : {}),
    ...(fields.installedAt ? { installedAt: fields.installedAt } : {}),
    ...(fields.artifactKind ? { artifactKind: fields.artifactKind } : {}),
    ...(fields.artifactFormat ? { artifactFormat: fields.artifactFormat } : {}),
    ...(fields.npmIntegrity ? { npmIntegrity: fields.npmIntegrity } : {}),
    ...(fields.npmShasum ? { npmShasum: fields.npmShasum } : {}),
    ...(fields.npmTarballName ? { npmTarballName: fields.npmTarballName } : {}),
    ...(fields.clawpackSha256 ? { clawpackSha256: fields.clawpackSha256 } : {}),
    ...(fields.clawpackSpecVersion !== undefined
      ? { clawpackSpecVersion: fields.clawpackSpecVersion }
      : {}),
    ...(fields.clawpackManifestSha256
      ? { clawpackManifestSha256: fields.clawpackManifestSha256 }
      : {}),
    ...(fields.clawpackSize !== undefined ? { clawpackSize: fields.clawpackSize } : {}),
  };
}
