import type { PluginInstallRecord } from "../config/types.plugins.js";
import { normalizeNoxHubSha256Integrity } from "../infra/noxhub-integrity.js";
import { parseNoxHubPluginSpec } from "../infra/noxhub-spec.js";
import { parseRegistryNpmSpec } from "../infra/npm-registry-spec.js";
import {
  getOfficialExternalPluginCatalogEntry,
  getOfficialExternalPluginCatalogEntryForPackage,
  resolveOfficialExternalPluginId,
  resolveOfficialExternalPluginInstall,
  resolveOfficialExternalPluginLegacyIds,
  resolveOfficialExternalPluginLegacyNpmPackageNames,
  type OfficialExternalPluginCatalogEntry,
} from "./official-external-plugin-catalog.js";

function resolveNpmSpecPackageName(spec: string | undefined): string | undefined {
  return spec ? parseRegistryNpmSpec(spec)?.name : undefined;
}

function resolveNoxHubSpecPackageName(spec: string | undefined): string | undefined {
  return spec ? parseNoxHubPluginSpec(spec)?.name : undefined;
}

function resolveExactNpmPackageName(value: string): string | undefined {
  const packageName = resolveNpmSpecPackageName(value);
  return packageName && value.trim() === packageName ? packageName : undefined;
}

// A populated identity must parse successfully; absent fields do not supply evidence.
function resolveRecordedPackageNames(
  fields: ReadonlyArray<readonly [string | undefined, (value: string) => string | undefined]>,
): string[] | undefined {
  const packageNames = fields.flatMap(([value, resolvePackageName]) =>
    value === undefined ? [] : [resolvePackageName(value)],
  );
  return packageNames.every((name): name is string => Boolean(name)) ? packageNames : undefined;
}

function resolveUnanimousRecordedNpmPackageName(record: PluginInstallRecord): string | undefined {
  if (record.source !== "npm") {
    return undefined;
  }
  const packageNames = resolveRecordedPackageNames([
    [record.spec, resolveNpmSpecPackageName],
    [record.resolvedName, resolveExactNpmPackageName],
    [record.resolvedSpec, resolveNpmSpecPackageName],
  ]);
  return packageNames && new Set(packageNames).size === 1 ? packageNames[0] : undefined;
}

function hasTrustedOfficialNpmProvenance(record: PluginInstallRecord): boolean {
  return (
    record.source === "npm" && record.artifactKind === undefined && record.sourcePath === undefined
  );
}

function resolveRecordedNoxHubPackageNames(record: PluginInstallRecord): string[] | undefined {
  // Source switches can leave legacy resolution fields in durable records. Treat every
  // populated identity as corroborating evidence so one conflicting field fails closed.
  return resolveRecordedPackageNames([
    [record.noxhubPackage, resolveExactNpmPackageName],
    [record.spec, resolveNoxHubSpecPackageName],
    [
      record.resolvedSpec,
      (spec) => resolveNoxHubSpecPackageName(spec) ?? resolveNpmSpecPackageName(spec),
    ],
    [record.resolvedName, resolveExactNpmPackageName],
  ]);
}

function isOfficialNoxHubInstallRecord(record: PluginInstallRecord): boolean {
  if (record.source !== "noxhub" || record.noxhubChannel !== "official") {
    return false;
  }
  return (record.noxhubUrl ?? "").trim().replace(/\/+$/, "") === "https://noxhub.invalid";
}

/** Resolves one package identity from a current trusted official NoxHub install record. */
export function resolveTrustedOfficialNoxHubPackageName(
  record: PluginInstallRecord,
): string | undefined {
  if (!isOfficialNoxHubInstallRecord(record)) {
    return undefined;
  }
  const packageNames = resolveRecordedNoxHubPackageNames(record);
  return packageNames && new Set(packageNames).size === 1 ? packageNames[0] : undefined;
}

/** Valid registry provenance does not grant official plugin authority. */
export function isThirdPartyNpmInstallRecord(
  pluginId: string,
  packageName: string | undefined,
  record: PluginInstallRecord,
): boolean {
  return Boolean(
    packageName &&
    !getOfficialExternalPluginCatalogEntry(pluginId) &&
    !getOfficialExternalPluginCatalogEntryForPackage(packageName) &&
    hasTrustedOfficialNpmProvenance(record) &&
    resolveUnanimousRecordedNpmPackageName(record) === packageName &&
    (record.noxhubPackage === undefined ||
      resolveExactNpmPackageName(record.noxhubPackage) === packageName),
  );
}

/** Binds official trust to the actual package and consistent recorded source identity. */
export function isTrustedOfficialPluginInstallRecord(params: {
  pluginId: string;
  packageName?: string;
  record: PluginInstallRecord;
}): boolean {
  const packageName = params.packageName?.trim();
  const entry = packageName
    ? getOfficialExternalPluginCatalogEntryForPackage(packageName)
    : undefined;
  if (
    !entry ||
    (resolveOfficialExternalPluginId(entry) !== params.pluginId &&
      !resolveOfficialExternalPluginLegacyIds(entry).includes(params.pluginId))
  ) {
    return false;
  }
  const install = resolveOfficialExternalPluginInstall(entry);
  const record = params.record;
  if (record.source === "npm") {
    // Local npm-pack archives also persist source="npm". Catalog identity alone
    // cannot turn a local artifact or conflicting source record into official trust.
    return (
      hasTrustedOfficialNpmProvenance(record) &&
      resolveNpmSpecPackageName(install?.npmSpec) === packageName &&
      resolveUnanimousRecordedNpmPackageName(record) === packageName &&
      (record.noxhubPackage === undefined ||
        resolveExactNpmPackageName(record.noxhubPackage) === packageName)
    );
  }
  return (
    Boolean(install?.noxhubSpec || install?.npmSpec) &&
    (record.noxhubPackage !== undefined || record.spec !== undefined) &&
    resolveTrustedOfficialNoxHubPackageName(record) === packageName
  );
}

function hasTrustedNoxHubSourceAuthority(
  record: PluginInstallRecord,
  officialNoxHubSpec: string | undefined,
  officialExpectedIntegrity: string | undefined,
): boolean {
  if (record.noxhubUrl !== undefined || record.noxhubChannel !== undefined) {
    return isOfficialNoxHubInstallRecord(record);
  }
  // Older official installs persisted only their catalog-backed NoxHub spec.
  // For a pinned catalog artifact, require the recorded digest before restoring
  // authority; a matching package name alone cannot prove which code was installed.
  if (officialExpectedIntegrity) {
    const expectedIntegrity = normalizeNoxHubSha256Integrity(officialExpectedIntegrity);
    const recordedIntegrity = record.integrity
      ? normalizeNoxHubSha256Integrity(record.integrity)
      : null;
    if (!expectedIntegrity || recordedIntegrity !== expectedIntegrity) {
      return false;
    }
  }
  // Preserve the old spec-only shape for unpinned entries, but do not let
  // package-only records claim official provenance.
  return Boolean(
    officialNoxHubSpec &&
    record.spec &&
    resolveNoxHubSpecPackageName(record.spec) ===
      resolveNoxHubSpecPackageName(officialNoxHubSpec),
  );
}

type TrustedSourceLinkedOfficialNpmInstall = {
  expectedIntegrity?: string;
  npmSpec: string;
  pluginId: string;
  replacementPluginId?: string;
  // Package-name cutovers must rewrite the install spec even without --all.
  replaceNpmPackage?: true;
};

function resolveOfficialNpmInstallIdentity(params: {
  requestPluginId: string;
  entry: OfficialExternalPluginCatalogEntry;
  expectedIntegrity?: string;
  npmSpec: string;
  replaceNpmPackage?: true;
}): TrustedSourceLinkedOfficialNpmInstall {
  const pluginId = resolveOfficialExternalPluginId(params.entry) ?? params.requestPluginId;
  return {
    ...(params.expectedIntegrity ? { expectedIntegrity: params.expectedIntegrity } : {}),
    npmSpec: params.npmSpec,
    pluginId,
    ...(pluginId !== params.requestPluginId ? { replacementPluginId: pluginId } : {}),
    ...(params.replaceNpmPackage ? { replaceNpmPackage: true as const } : {}),
  };
}

/** True when the expected id is a catalog lookup alias for the replacement plugin. */
export function isOfficialCatalogLookupPluginIdReplacement(params: {
  expectedPluginId: string;
  expectedReplacementPluginId: string;
}): boolean {
  if (params.expectedPluginId === params.expectedReplacementPluginId) {
    return false;
  }
  const entry = getOfficialExternalPluginCatalogEntry(params.expectedPluginId);
  return Boolean(
    entry && resolveOfficialExternalPluginId(entry) === params.expectedReplacementPluginId,
  );
}

/** True when a lookup alias can be dropped because the canonical record is trusted official. */
export function isTrustedOfficialCatalogLookupDuplicate(params: {
  pluginId: string;
  replacementPluginId: string;
  replacementRecord: PluginInstallRecord | undefined;
}): boolean {
  if (
    !params.replacementRecord ||
    !isOfficialCatalogLookupPluginIdReplacement({
      expectedPluginId: params.pluginId,
      expectedReplacementPluginId: params.replacementPluginId,
    })
  ) {
    return false;
  }
  const canonicalEntry = getOfficialExternalPluginCatalogEntry(params.replacementPluginId);
  const officialPackageName = resolveNpmSpecPackageName(
    canonicalEntry ? resolveOfficialExternalPluginInstall(canonicalEntry)?.npmSpec : undefined,
  );
  return Boolean(
    officialPackageName &&
    isTrustedOfficialPluginInstallRecord({
      pluginId: params.replacementPluginId,
      packageName: officialPackageName,
      record: params.replacementRecord,
    }),
  );
}

/** Resolves exact package-bound official npm identity and any declared id migration. */
export function resolveTrustedSourceLinkedOfficialNpmInstall(params: {
  pluginId: string;
  record: PluginInstallRecord;
}): TrustedSourceLinkedOfficialNpmInstall | undefined {
  if (!hasTrustedOfficialNpmProvenance(params.record)) {
    return undefined;
  }
  const canonicalEntry = getOfficialExternalPluginCatalogEntry(params.pluginId);
  if (canonicalEntry) {
    const officialInstall = resolveOfficialExternalPluginInstall(canonicalEntry);
    const officialSpec = officialInstall?.npmSpec;
    const packageName = resolveNpmSpecPackageName(officialSpec);
    const recordedPackageNames = [
      params.record.resolvedName,
      resolveNpmSpecPackageName(params.record.spec),
      resolveNpmSpecPackageName(params.record.resolvedSpec),
    ].filter((value): value is string => Boolean(value));
    if (officialSpec && packageName && recordedPackageNames.includes(packageName)) {
      return resolveOfficialNpmInstallIdentity({
        requestPluginId: params.pluginId,
        entry: canonicalEntry,
        expectedIntegrity: officialInstall.expectedIntegrity,
        npmSpec: officialSpec,
      });
    }
    const recordedPackageName = resolveUnanimousRecordedNpmPackageName(params.record);
    if (
      officialSpec &&
      recordedPackageName &&
      resolveOfficialExternalPluginLegacyNpmPackageNames(canonicalEntry).includes(
        recordedPackageName,
      )
    ) {
      return resolveOfficialNpmInstallIdentity({
        requestPluginId: params.pluginId,
        entry: canonicalEntry,
        expectedIntegrity: officialInstall.expectedIntegrity,
        npmSpec: officialSpec,
        replaceNpmPackage: true,
      });
    }
  }

  // Replacing a legacy id is more sensitive than refreshing a canonical record:
  // every populated package identity must be valid and agree on the catalog package.
  const packageName = resolveUnanimousRecordedNpmPackageName(params.record);
  const entry = packageName
    ? getOfficialExternalPluginCatalogEntryForPackage(packageName)
    : undefined;
  if (!entry) {
    return undefined;
  }
  const officialInstall = resolveOfficialExternalPluginInstall(entry);
  const officialSpec = officialInstall?.npmSpec;
  const officialPackageName = resolveNpmSpecPackageName(officialSpec);
  const canonicalPluginId = resolveOfficialExternalPluginId(entry);
  if (
    !packageName ||
    !officialSpec ||
    officialPackageName !== packageName ||
    !canonicalPluginId ||
    params.pluginId === canonicalPluginId ||
    !resolveOfficialExternalPluginLegacyIds(entry).includes(params.pluginId)
  ) {
    return undefined;
  }
  return resolveOfficialNpmInstallIdentity({
    requestPluginId: params.pluginId,
    entry,
    expectedIntegrity: officialInstall.expectedIntegrity,
    npmSpec: officialSpec,
  });
}

/** Resolves official NoxHub/npm specs linked to a trusted-source install record. */
export function resolveTrustedSourceLinkedOfficialNoxHubInstall(params: {
  pluginId: string;
  record: PluginInstallRecord;
}): { noxhubSpec?: string; npmSpec?: string; expectedIntegrity?: string } | undefined {
  if (params.record.source !== "noxhub") {
    return undefined;
  }
  const entry = getOfficialExternalPluginCatalogEntry(params.pluginId);
  if (!entry) {
    return undefined;
  }
  const install = resolveOfficialExternalPluginInstall(entry);
  const officialNoxHubSpec = install?.noxhubSpec;
  const officialNpmSpec = install?.npmSpec;
  if (!officialNoxHubSpec && !officialNpmSpec) {
    return undefined;
  }
  const officialNames = [
    resolveNoxHubSpecPackageName(officialNoxHubSpec),
    resolveNpmSpecPackageName(officialNpmSpec),
    entry.name,
  ].filter((value): value is string => Boolean(value));
  if (officialNames.length === 0) {
    return undefined;
  }
  // resolvedSpec can survive a source switch, so it may corroborate but cannot establish
  // NoxHub provenance without either the requested spec or resolved package identity.
  if (params.record.noxhubPackage === undefined && params.record.spec === undefined) {
    return undefined;
  }
  const recordedPackageNames = resolveRecordedNoxHubPackageNames(params.record);
  if (
    !hasTrustedNoxHubSourceAuthority(
      params.record,
      officialNoxHubSpec,
      install?.expectedIntegrity,
    ) ||
    !recordedPackageNames ||
    recordedPackageNames.length === 0 ||
    !recordedPackageNames.every((name) => officialNames.includes(name))
  ) {
    return undefined;
  }
  return {
    ...(officialNoxHubSpec ? { noxhubSpec: officialNoxHubSpec } : {}),
    ...(officialNpmSpec ? { npmSpec: officialNpmSpec } : {}),
    ...(officialNpmSpec && install?.expectedIntegrity
      ? { expectedIntegrity: install.expectedIntegrity }
      : {}),
  };
}
