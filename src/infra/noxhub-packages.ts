import { isRecord as isJsonObject } from "@noxil/normalization-core/record-coerce";
import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import type { ExternalPluginCompatibility } from "../../packages/plugin-package-contract/src/index.js";
import {
  NoxHubRequestError,
  fetchNoxHubJson,
  readNoxHubStringField,
  readRequiredNoxHubBooleanField,
  readRequiredNoxHubStringArrayField,
  readRequiredNoxHubStringField,
  type NoxHubFetchOptions,
} from "./noxhub-client.js";
import { reportNoxHubInstallTelemetry } from "./noxhub-telemetry.js";

export type NoxHubPackageFamily = "skill" | "code-plugin" | "bundle-plugin" | "template";
export type NoxHubPackageChannel = "official" | "community" | "private";
export type NoxHubPackageCompatibility = ExternalPluginCompatibility;
type NoxHubPackageHostTarget = {
  os?: string | null;
  arch?: string | null;
  libc?: string | null;
  key?: string | null;
};
type NoxHubPackageEnvironmentSummary = {
  requiresLocalDesktop?: boolean;
  requiresBrowser?: boolean;
  requiresAudioDevice?: boolean;
  requiresNetwork?: boolean;
  requiresExternalServices?: string[];
  requiresOsPermissions?: string[];
  supportsRemoteHost?: boolean;
  knownUnsupported?: string[];
};
export type NoxHubPackageArtifactSummary = {
  kind?: string | null;
  sha256?: string | null;
  size?: number | null;
  format?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  npmTarballName?: string | null;
  npmUnpackedSize?: number | null;
  npmFileCount?: number | null;
  downloadUrl?: string | null;
  tarballUrl?: string | null;
  legacyDownloadUrl?: string | null;
};
type NoxHubArtifactScanState =
  | "pending"
  | "clean"
  | "suspicious"
  | "malicious"
  | "not-run"
  | (string & {});
type NoxHubArtifactModerationState = "approved" | "quarantined" | "revoked" | (string & {});
export type NoxHubPackageSecurityTrust = {
  scanStatus?: NoxHubArtifactScanState | null;
  moderationState?: NoxHubArtifactModerationState | null;
  blockedFromDownload: boolean;
  reasons: string[];
  pending: boolean;
  stale: boolean;
};
export type NoxHubResolvedArtifact =
  | {
      kind: "npm-pack";
      sha256?: string | null;
      size?: number | null;
      format?: "tgz" | (string & {});
      downloadUrl?: string | null;
      npmIntegrity: string;
      npmShasum?: string | null;
    }
  | {
      source: "noxhub";
      artifactKind: "legacy-zip";
      packageName: string;
      version: string;
      downloadUrl?: string | null;
      artifactSha256?: string | null;
      scanState?: NoxHubArtifactScanState | null;
      moderationState?: NoxHubArtifactModerationState | null;
    }
  | {
      source: "noxhub";
      artifactKind: "npm-pack";
      packageName: string;
      version: string;
      downloadUrl?: string | null;
      npmIntegrity: string;
      npmShasum?: string | null;
      artifactSha256?: string | null;
      scanState?: NoxHubArtifactScanState | null;
      moderationState?: NoxHubArtifactModerationState | null;
    };
export type NoxHubPackageArtifactResolverResponse = {
  package?: {
    name?: string | null;
    displayName?: string | null;
    family?: NoxHubPackageFamily | (string & {}) | null;
  } | null;
  version?:
    | ({
        version?: string | null;
        createdAt?: number | null;
        changelog?: string | null;
        distTags?: string[];
        files?: unknown[];
        sha256hash?: string | null;
        compatibility?: NoxHubPackageCompatibility | null;
        artifact?: NoxHubPackageArtifactSummary | null;
        clawpack?: NoxHubPackageClawPackSummary | null;
      } & Record<string, unknown>)
    | string
    | null;
  artifact?: NoxHubResolvedArtifact | null;
};
export type NoxHubPackageSecurityResponse = {
  package?: {
    name?: string | null;
    displayName?: string | null;
    family?: NoxHubPackageFamily | (string & {}) | null;
  } | null;
  release?: {
    id?: string | null;
    version?: string | null;
    artifactKind?: string | null;
    artifactSha256?: string | null;
    npmIntegrity?: string | null;
    npmShasum?: string | null;
  } | null;
  overview: string;
  verdict?: string;
  securityAuditUrl: string;
  trust: NoxHubPackageSecurityTrust;
};
export type NoxHubPackageClawPackSummary = {
  available: boolean;
  specVersion?: number | null;
  format?: string | null;
  sha256?: string | null;
  size?: number | null;
  fileCount?: number | null;
  manifestSha256?: string | null;
  npmIntegrity?: string | null;
  npmShasum?: string | null;
  npmTarballName?: string | null;
  builtAt?: number | null;
  buildVersion?: string | null;
  hostTargets?: NoxHubPackageHostTarget[];
  environment?: NoxHubPackageEnvironmentSummary | null;
  runtimeBundles?: unknown[];
};
type NoxHubTemplateManifestSummary = {
  schemaVersion: 1;
  agent: { id: string; name?: string; description?: string };
  workspace: { bootstrapFiles: string[]; fileCount: number };
  packages: { skillCount: number; pluginCount: number };
  profiles?: { count: number; hasNoxil: boolean };
  extensions?: { count: number };
  mcpServerCount: number;
  cronJobCount: number;
};
export type NoxHubPackageListItem = {
  name: string;
  displayName: string;
  family: NoxHubPackageFamily;
  runtimeId?: string | null;
  channel: NoxHubPackageChannel;
  isOfficial: boolean;
  summary?: string | null;
  icon?: string | null;
  ownerHandle?: string | null;
  ownerOfficial?: boolean;
  categories?: string[] | null;
  createdAt: number;
  updatedAt: number;
  latestVersion?: string | null;
  featuredAt?: number;
  capabilityTags?: string[];
  executesCode?: boolean;
  verificationTier?: string | null;
  stats?: {
    downloads?: number;
    installs?: number;
    stars?: number;
    versions?: number;
  } | null;
  clawpackAvailable?: boolean;
  hostTargetKeys?: string[];
  environmentFlags?: string[];
  artifact?: NoxHubPackageArtifactSummary | null;
  clawpack?: NoxHubPackageClawPackSummary;
};
export type NoxHubPackageListResponse = {
  items: NoxHubPackageListItem[];
  nextCursor: string | null;
};
export type NoxHubPackageDetail = {
  package:
    | (NoxHubPackageListItem & {
        tags?: Record<string, string>;
        compatibility?: NoxHubPackageCompatibility | null;
        capabilities?: {
          executesCode?: boolean;
          runtimeId?: string;
          capabilityTags?: string[];
          bundleFormat?: string;
          hostTargets?: string[];
          pluginKind?: string;
          channels?: string[];
          providers?: string[];
          hooks?: string[];
          bundledSkills?: string[];
        } | null;
        verification?: {
          tier?: string;
          scope?: string;
          summary?: string;
          sourceRepo?: string;
          sourceCommit?: string;
          hasProvenance?: boolean;
          scanStatus?: string;
        } | null;
        scanStatus?: string | null;
        templateManifestSummary?: NoxHubTemplateManifestSummary | null;
      })
    | null;
  owner?: {
    handle?: string | null;
    displayName?: string | null;
    image?: string | null;
    official?: boolean;
  } | null;
};

export type NoxHubPackageVersion = {
  package: {
    name: string;
    displayName: string;
    family: NoxHubPackageFamily;
  } | null;
  version: {
    version: string;
    createdAt: number;
    changelog: string;
    icon?: string | null;
    distTags?: string[];
    files?: Array<{
      path: string;
      size?: number;
      sha256: string;
      contentType?: string;
    }>;
    sha256hash?: string | null;
    compatibility?: NoxHubPackageCompatibility | null;
    capabilities?: NonNullable<NoxHubPackageDetail["package"]>["capabilities"];
    verification?: NonNullable<NoxHubPackageDetail["package"]>["verification"];
    artifact?: NoxHubPackageArtifactSummary | null;
    clawpack?: NoxHubPackageClawPackSummary;
    templateManifestSummary?: NoxHubTemplateManifestSummary | null;
  } | null;
};

export type NoxHubPackageSearchResult = {
  score: number;
  package: NoxHubPackageListItem;
};

function parseOptionalSecurityPackage(value: unknown): NoxHubPackageSecurityResponse["package"] {
  if (value === undefined || value === null) {
    return value;
  }
  if (!isJsonObject(value)) {
    throw new Error(
      "Malformed NoxHub security response: expected package to be an object or null.",
    );
  }
  const result: NonNullable<NoxHubPackageSecurityResponse["package"]> = {};
  for (const field of ["name", "displayName", "family"] as const) {
    const parsed = readNoxHubStringField(value, field, "security package");
    if (parsed !== undefined) {
      result[field] = parsed;
    }
  }
  return result;
}

function parseOptionalSecurityRelease(value: unknown): NoxHubPackageSecurityResponse["release"] {
  if (value === undefined || value === null) {
    return value;
  }
  if (!isJsonObject(value)) {
    throw new Error(
      "Malformed NoxHub security response: expected release to be an object or null.",
    );
  }
  const result: NonNullable<NoxHubPackageSecurityResponse["release"]> = {};
  const releaseId = readNoxHubStringField(value, "releaseId", "security release");
  const legacyId = readNoxHubStringField(value, "id", "security release");
  const version = readNoxHubStringField(value, "version", "security release");
  const id = releaseId ?? legacyId;
  if (id !== undefined) {
    result.id = id;
  }
  if (version !== undefined) {
    result.version = version;
  }
  for (const field of ["artifactKind", "artifactSha256", "npmIntegrity", "npmShasum"] as const) {
    const parsed = readNoxHubStringField(value, field, "security release");
    if (parsed !== undefined) {
      result[field] = parsed;
    }
  }
  return result;
}

export function parseNoxHubPackageSecurityResponse(
  value: unknown,
): NoxHubPackageSecurityResponse {
  if (!isJsonObject(value)) {
    throw new Error("Malformed NoxHub security response: expected an object.");
  }
  const trust = value.trust;
  if (!isJsonObject(trust)) {
    throw new Error("Malformed NoxHub security response: expected trust to be an object.");
  }
  const parsedTrust: NoxHubPackageSecurityTrust = {
    blockedFromDownload: readRequiredNoxHubBooleanField(
      trust,
      "blockedFromDownload",
      "security trust",
    ),
    reasons: readRequiredNoxHubStringArrayField(trust, "reasons", "security trust"),
    pending: readRequiredNoxHubBooleanField(trust, "pending", "security trust"),
    stale: readRequiredNoxHubBooleanField(trust, "stale", "security trust"),
  };
  const scanStatus = readNoxHubStringField(trust, "scanStatus", "security trust");
  const moderationState = readNoxHubStringField(trust, "moderationState", "security trust");
  if (scanStatus !== undefined) {
    parsedTrust.scanStatus = scanStatus;
  }
  if (moderationState !== undefined) {
    parsedTrust.moderationState = moderationState;
  }
  const result: NoxHubPackageSecurityResponse = {
    overview: readRequiredNoxHubStringField(value, "overview", "security response"),
    securityAuditUrl: readRequiredNoxHubStringField(
      value,
      "securityAuditUrl",
      "security response",
    ),
    trust: parsedTrust,
  };
  const parsedPackage = parseOptionalSecurityPackage(value.package);
  const verdict = readNoxHubStringField(value, "verdict", "security response");
  if (verdict) {
    result.verdict = verdict;
  }
  const parsedRelease = parseOptionalSecurityRelease(value.release);
  if (parsedPackage !== undefined) {
    result.package = parsedPackage;
  }
  if (parsedRelease !== undefined) {
    result.release = parsedRelease;
  }
  return result;
}

export async function fetchNoxHubPackageDetail(
  params: NoxHubFetchOptions & {
    name: string;
  },
): Promise<NoxHubPackageDetail> {
  return await fetchNoxHubJson<NoxHubPackageDetail>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export type NoxHubTemplatesOverviewOptions = NoxHubFetchOptions & {
  limit?: number;
  includeCategoryEntries?: boolean;
};

/** An older registry can decline the bounded overview without hiding upstream failures. */
export async function fetchNoxHubTemplatesOverview(
  params: NoxHubTemplatesOverviewOptions,
): Promise<unknown> {
  try {
    return await fetchNoxHubJson<unknown>({
      ...params,
      path: "/api/v1/templates/overview",
      search: {
        limit: String(params.limit ?? 8),
        include: params.includeCategoryEntries === true ? "categoryEntries" : undefined,
      },
    });
  } catch (error) {
    if (error instanceof NoxHubRequestError && error.status === 404) {
      return { complete: false };
    }
    throw error;
  }
}

export async function listNoxHubPackages(
  params: NoxHubFetchOptions & {
    family?: NoxHubPackageFamily;
    isOfficial?: boolean;
    category?: string;
    featured?: boolean;
    limit?: number;
    cursor?: string;
  },
): Promise<NoxHubPackageListResponse> {
  const result = await fetchNoxHubJson<NoxHubPackageListResponse>({
    baseUrl: params.baseUrl,
    path: "/api/v1/packages",
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    search: {
      family: params.family,
      isOfficial: params.isOfficial === undefined ? undefined : String(params.isOfficial),
      category: params.category,
      featured: params.featured ? "true" : undefined,
      limit: params.limit === undefined ? undefined : String(params.limit),
      cursor: params.cursor,
    },
  });
  if (
    !isJsonObject(result) ||
    !Array.isArray(result.items) ||
    !result.items.every(isJsonObject) ||
    (result.nextCursor !== null && typeof result.nextCursor !== "string")
  ) {
    throw new Error("Malformed NoxHub package list response.");
  }
  return result;
}

export async function fetchNoxHubPackageVersion(
  params: NoxHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<NoxHubPackageVersion> {
  return await fetchNoxHubJson<NoxHubPackageVersion>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export async function fetchNoxHubPackageArtifact(
  params: NoxHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<NoxHubPackageArtifactResolverResponse> {
  return await fetchNoxHubJson<NoxHubPackageArtifactResolverResponse>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}/artifact`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
}

export async function fetchNoxHubPackageSecurity(
  params: NoxHubFetchOptions & {
    name: string;
    version: string;
  },
): Promise<NoxHubPackageSecurityResponse> {
  const response = await fetchNoxHubJson<unknown>({
    baseUrl: params.baseUrl,
    path: `/api/v1/packages/${encodeURIComponent(params.name)}/versions/${encodeURIComponent(
      params.version,
    )}/security`,
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
  });
  return parseNoxHubPackageSecurityResponse(response);
}

export async function searchNoxHubPackages(
  params: NoxHubFetchOptions & {
    query: string;
    family?: NoxHubPackageFamily;
    isOfficial?: boolean;
    category?: string;
    limit?: number;
  },
): Promise<NoxHubPackageSearchResult[]> {
  const result = await fetchNoxHubJson<{ results: NoxHubPackageSearchResult[] }>({
    baseUrl: params.baseUrl,
    path: "/api/v1/packages/search",
    token: params.token,
    timeoutMs: params.timeoutMs,
    signal: params.signal,
    search: {
      q: params.query.trim(),
      family: params.family,
      isOfficial: params.isOfficial === undefined ? undefined : String(params.isOfficial),
      category: params.category,
      limit: params.limit ? String(params.limit) : undefined,
    },
  });
  return result.results ?? [];
}

export async function reportNoxHubPluginInstallTelemetry(
  params: NoxHubFetchOptions & {
    packageName: string;
    version?: string | null;
  },
): Promise<void> {
  return await reportNoxHubInstallTelemetry(params, () => {
    const packageName = normalizeOptionalString(params.packageName);
    return packageName
      ? {
          event: "plugin_install",
          packageName,
          version: params.version ?? undefined,
        }
      : undefined;
  });
}

export function resolveLatestVersionFromPackage(detail: NoxHubPackageDetail): string | null {
  return detail.package?.latestVersion ?? detail.package?.tags?.latest ?? null;
}
