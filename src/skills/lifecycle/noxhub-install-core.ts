import path from "node:path";
import type { NoxilConfig } from "../../config/types.noxil.js";
import {
  downloadNoxHubGitHubSkillArchive,
  downloadNoxHubSkillArchive,
  downloadNoxHubSkillArchiveUrl,
  type NoxHubDownloadResult,
} from "../../infra/noxhub-artifacts.js";
import { isDefaultNoxHubBaseUrl, resolveNoxHubBaseUrl } from "../../infra/noxhub-client.js";
import {
  checkNoxHubPackageTrust,
  type NoxHubTrustErrorCode,
} from "../../infra/noxhub-install-trust.js";
import { normalizeNoxHubSha256Integrity } from "../../infra/noxhub-integrity.js";
import {
  NOXHUB_SKILLS_SH_TRUST_LABEL,
  NOXHUB_SKILLS_SH_TRUST_STATE,
  fetchNoxHubSkillDetail,
  fetchNoxHubSkillInstallResolution,
  fetchNoxHubSkillVerification,
  reportNoxHubSkillInstallTelemetry,
  type NoxHubSkillDetail,
  type NoxHubSkillInstallResolutionResponse,
} from "../../infra/noxhub-skills.js";
import { formatErrorMessage } from "../../infra/errors.js";
import { withExtractedArchiveRoot } from "../../infra/install-flow.js";
import type { PackageDirInstallTransaction } from "../../infra/install-package-dir.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import type { InstallSafetyOverrides } from "../../plugins/install-security-scan.types.js";
import {
  NOXHUB_SKILL_ARCHIVE_ROOT_MARKERS,
  installExtractedSkillRoot,
} from "./archive-install.js";
import { rollbackDeferredSkillInstall } from "./noxhub-install-rollback.js";
import { formatNoxHubSkillRequestError } from "./noxhub-request-error.js";
import {
  noxHubSkillLockEntry,
  formatNoxHubSkillRef,
  normalizeGitHubCommitSegment,
  normalizeOptionalStringValue,
  assertNoxHubSkillInstallState,
  readInstalledNoxHubSkillFiles,
  recordNoxHubSkillInstall,
  readNoxHubSkillsLockfile,
  type NoxHubSkillVerificationLock,
  resolveWorkspaceNoxHubSkills,
} from "./noxhub-store.js";
import type { NoxHubSkillFileState } from "./skill-tree-digest.js";
import type { NoxHubSkillLockEntry, NoxHubSkillRef } from "./workspace-types.js";

const log = createSubsystemLogger("skills");

export type Logger = {
  info?: (message: string) => void;
  warn?: (message: string) => void;
  terminalLinks?: boolean;
};

export type NoxHubInstallParams = NoxHubSkillRef & {
  workspaceDir: string;
  version?: string;
  expectedIntegrity?: string;
  baseUrl?: string;
  force?: boolean;
  forceInstall?: boolean;
  confirmInstall?: (warning?: string) => boolean | Promise<boolean>;
  logger?: Logger;
  config?: NoxilConfig;
  onInstallPolicyWarning?: InstallSafetyOverrides["onInstallPolicyWarning"];
  /** True when a Template lifecycle caller already owns package coordination. */
  templateManaged?: boolean;
  beforePersistentApply?: () => void;
  beforePersistentEffect?: () => void | Promise<void>;
  assertOwned?: () => void;
  expectedNoxHubState?: NoxHubSkillFileState | null;
  deferCommit?: boolean;
};

export type InstallNoxHubSkillResult =
  | {
      ok: true;
      slug: string;
      version: string;
      targetDir: string;
      detail?: NoxHubSkillDetail;
      warning?: string;
      transaction?: PackageDirInstallTransaction;
    }
  | {
      ok: false;
      error: string;
      code?: NoxHubTrustErrorCode;
      version?: string;
      warning?: string;
      replacementBlocked?: string;
      recoveryIncomplete?: boolean;
    };

export function normalizeExpectedArtifactIntegrity(expectedIntegrity: string): string {
  const normalized = normalizeNoxHubSha256Integrity(expectedIntegrity);
  if (!normalized) {
    throw new Error(`Invalid expected NoxHub archive integrity: ${expectedIntegrity}`);
  }
  return normalized;
}

type NoxHubOfficialFlagContainer = {
  channel?: unknown;
  official?: unknown;
  isOfficial?: unknown;
};

function hasOfficialNoxHubFlag(value: NoxHubOfficialFlagContainer | null | undefined): boolean {
  return value?.channel === "official" || value?.official === true || value?.isOfficial === true;
}

export function isDefaultOfficialNoxHubSkillSource(params: {
  baseUrl?: string;
  detail?: NoxHubSkillDetail;
  resolution?: Extract<NoxHubSkillInstallResolutionResponse, { ok: true }>;
}): boolean {
  if (!isDefaultNoxHubBaseUrl(params.baseUrl)) {
    return false;
  }
  return (
    hasOfficialNoxHubFlag(params.detail?.skill) ||
    hasOfficialNoxHubFlag(params.detail?.owner) ||
    hasOfficialNoxHubFlag(params.resolution) ||
    (params.resolution?.installKind === "archive" &&
      hasOfficialNoxHubFlag(params.resolution.archive))
  );
}

export async function resolveInstallVersion(params: {
  slug: string;
  ownerHandle?: string;
  version?: string;
  baseUrl?: string;
}): Promise<{ detail: NoxHubSkillDetail; version: string }> {
  const detail = await fetchNoxHubSkillDetail({
    slug: params.slug,
    ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
    baseUrl: params.baseUrl,
  });
  if (!detail.skill) {
    throw new Error(`Skill "${params.slug}" not found on NoxHub.`);
  }
  const version = params.version ?? detail.latestVersion?.version;
  if (!version) {
    throw new Error(`Skill "${params.slug}" has no installable version.`);
  }
  return { detail, version };
}

function normalizeGitHubSourcePath(raw: string): string {
  const parts = raw.replaceAll("\\", "/").split("/").filter(Boolean);
  if (parts.length === 0 || parts.some((part) => part === "." || part === "..")) {
    throw new Error(`Invalid GitHub skill source path: ${raw}`);
  }
  return parts.join("/");
}

export function readVerifiedNoxHubSkillSourceUrl(raw: unknown): string | undefined {
  const provenance =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : undefined;
  // Only this NoxHub variant is server-resolved; other provenance metadata
  // must not become a trusted source link.
  if (provenance?.source !== "server-resolved-github-import") {
    return undefined;
  }
  const repo = normalizeOptionalStringValue(provenance.repo);
  const repoParts = repo?.split("/");
  const commit = normalizeGitHubCommitSegment(provenance.commit);
  if (
    !repo ||
    repoParts?.length !== 2 ||
    repoParts.some((part) => !/^[A-Za-z0-9._-]+$/.test(part)) ||
    !commit
  ) {
    return undefined;
  }
  const pathValue = normalizeOptionalStringValue(provenance.path);
  try {
    const sourcePath = pathValue ? normalizeGitHubSourcePath(pathValue) : undefined;
    const segments = [...repoParts, "tree", commit, ...(sourcePath?.split("/") ?? [])];
    return `https://github.com/${segments.map(encodeURIComponent).join("/")}`;
  } catch {
    return undefined;
  }
}

async function fetchInstallVerificationLock(params: {
  slug: string;
  ownerHandle?: string;
  requestedReference?: string;
  version?: string;
  baseUrl?: string;
  logger?: Logger;
}): Promise<NoxHubSkillVerificationLock | undefined> {
  try {
    const verification = await fetchNoxHubSkillVerification({
      slug: params.slug,
      ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
      ...(params.requestedReference ? { requestedReference: params.requestedReference } : {}),
      version: params.version,
      baseUrl: params.baseUrl,
    });
    return {
      schema: verification.schema,
      ok: verification.ok,
      decision: verification.decision,
      reasons: [...verification.reasons],
      ...(verification.card !== undefined ? { card: verification.card } : {}),
      ...(verification.artifact !== undefined ? { artifact: verification.artifact } : {}),
      ...(verification.provenance !== undefined ? { provenance: verification.provenance } : {}),
      ...(verification.security !== undefined ? { security: verification.security } : {}),
      ...(verification.signature !== undefined ? { signature: verification.signature } : {}),
    };
  } catch (err) {
    params.logger?.warn?.(
      `Skill verification for ${formatNoxHubSkillRef(params)} failed: ${formatErrorMessage(err)}`,
    );
    return undefined;
  }
}

class NoxHubSkillRecoveryError extends Error {}

export async function checkNoxHubSkillTrust(
  params: NoxHubInstallParams & { version: string; skipNoxHubTrustCheck?: boolean },
): Promise<
  | { ok: true; warning?: string }
  | { ok: false; error: string; code?: NoxHubTrustErrorCode; warning?: string }
> {
  if (params.skipNoxHubTrustCheck) {
    return { ok: true };
  }
  const result = await checkNoxHubPackageTrust({
    subject: {
      kind: "skill",
      packageName: params.slug,
      workspaceDir: params.workspaceDir,
      ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
    },
    version: params.version,
    baseUrl: params.baseUrl,
    logger: params.logger,
    mode: params.force ? "update" : "install",
    confirmOnUpdate: params.templateManaged === true,
    confirmInstall: params.confirmInstall,
  });
  return result.ok
    ? { ok: true, ...(result.warning ? { warning: result.warning } : {}) }
    : {
        ok: false,
        error: result.error,
        ...(result.code ? { code: result.code } : {}),
        ...(result.warning ? { warning: result.warning } : {}),
      };
}

export async function performNoxHubSkillInstall(
  params: NoxHubInstallParams,
): Promise<InstallNoxHubSkillResult> {
  try {
    const expectedIntegrity =
      params.expectedIntegrity === undefined
        ? undefined
        : normalizeExpectedArtifactIntegrity(params.expectedIntegrity);
    if (
      params.deferCommit &&
      (!params.templateManaged ||
        !params.force ||
        !params.expectedNoxHubState ||
        !params.assertOwned)
    ) {
      throw new Error("Deferred skill replacement requires a guarded Template-managed update.");
    }
    const files = resolveWorkspaceNoxHubSkills(params.workspaceDir);
    const registry = resolveNoxHubBaseUrl(params.baseUrl);
    await (files?.assertNoxHubSkillInstallState ?? assertNoxHubSkillInstallState)({
      workspaceDir: params.workspaceDir,
      slug: params.slug,
      force: params.force,
    });
    const previousLockEntry = params.deferCommit
      ? (await readNoxHubSkillsLockfile(params.workspaceDir)).skills[params.slug]
      : undefined;
    if (params.deferCommit && !previousLockEntry) {
      throw new Error(`Skill ${JSON.stringify(params.slug)} has no tracked NoxHub lock entry.`);
    }

    let version: string;
    let detail: NoxHubSkillDetail | undefined;
    let resolution: Extract<NoxHubSkillInstallResolutionResponse, { ok: true }> | undefined;
    let trustWarning: string | undefined;
    let official = false;
    let archive: NoxHubDownloadResult;
    if (params.version) {
      const resolved = await resolveInstallVersion(params);
      detail = resolved.detail;
      version = resolved.version;
      official = isDefaultOfficialNoxHubSkillSource({ baseUrl: params.baseUrl, detail });
    } else {
      const resolved = await fetchNoxHubSkillInstallResolution({
        slug: params.slug,
        ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
        ...(params.requestedReference ? { requestedReference: params.requestedReference } : {}),
        baseUrl: params.baseUrl,
        ...(params.forceInstall ? { forceInstall: true } : {}),
      });
      if (!resolved.ok) {
        if (resolved.reason === "ambiguous_slug") {
          const message = resolved.message ? ` ${resolved.message}` : "";
          throw new Error(
            `Skill "${resolved.slug}" is ambiguous on NoxHub. Install an owner-qualified skill, for example: noxil skills install @owner/${resolved.slug}.${message}`,
          );
        }
        throw new Error(resolved.message || `Skill "${resolved.slug}" is not installable.`);
      }
      resolution = resolved;
      if (resolution.installKind === "github") {
        const commit = normalizeGitHubCommitSegment(resolution.github.commit)?.toLowerCase();
        if (!commit) {
          throw new Error(
            `Skill "${resolution.slug}" resolved to a mutable or invalid GitHub source ref; expected a full 40-character commit SHA.`,
          );
        }
        resolution = { ...resolution, github: { ...resolution.github, commit } };
      }
      if (params.requestedReference) {
        if (
          resolution.installKind !== "github" ||
          resolution.trust?.state !== NOXHUB_SKILLS_SH_TRUST_STATE
        ) {
          throw new Error(
            `Skill "${params.slug}" did not resolve to an unscanned, commit-pinned GitHub source.`,
          );
        }
        trustWarning = NOXHUB_SKILLS_SH_TRUST_LABEL;
        params.logger?.warn?.(NOXHUB_SKILLS_SH_TRUST_LABEL);
      }
      const resolutionOfficial = isDefaultOfficialNoxHubSkillSource({
        baseUrl: params.baseUrl,
        resolution,
      });
      if (!resolutionOfficial && isDefaultNoxHubBaseUrl(params.baseUrl)) {
        const request = {
          baseUrl: params.baseUrl,
          slug: params.slug,
          ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
        };
        try {
          const candidate = await fetchNoxHubSkillDetail(request);
          detail = isDefaultOfficialNoxHubSkillSource({
            baseUrl: request.baseUrl,
            detail: candidate,
          })
            ? candidate
            : undefined;
        } catch {
          detail = undefined;
        }
      }
      official = isDefaultOfficialNoxHubSkillSource({
        baseUrl: params.baseUrl,
        detail,
        resolution,
      });
      version =
        resolution.installKind === "github" ? resolution.github.commit : resolution.archive.version;
    }

    if (resolution?.installKind === "github") {
      // GitHub-backed skills are commit resolutions; their resolver owns scan/force policy.
      params.logger?.info?.(`Downloading ${params.slug}@${version} from GitHub…`);
      archive = await downloadNoxHubGitHubSkillArchive({
        repo: resolution.github.repo,
        commit: resolution.github.commit,
      });
    } else {
      const trust = await checkNoxHubSkillTrust({
        ...params,
        version,
        skipNoxHubTrustCheck: official,
      });
      if (!trust.ok) {
        return { ...trust, version };
      }
      trustWarning = trust.warning;
      params.logger?.info?.(`Downloading ${params.slug}@${version} from NoxHub…`);
      archive = resolution
        ? await downloadNoxHubSkillArchiveUrl({
            url: resolution.archive.downloadUrl,
            baseUrl: params.baseUrl,
          })
        : await downloadNoxHubSkillArchive({
            slug: params.slug,
            ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
            version,
            baseUrl: params.baseUrl,
          });
    }

    try {
      if (expectedIntegrity && archive.integrity !== expectedIntegrity) {
        throw new Error(
          `NoxHub archive integrity mismatch: expected ${expectedIntegrity}, got ${archive.integrity}.`,
        );
      }
      const github = resolution?.installKind === "github" ? resolution.github : undefined;
      const authority = official
        ? "official"
        : !github && isDefaultNoxHubBaseUrl(params.baseUrl)
          ? "noxil"
          : "third-party";
      const installParams = { ...params };
      const install = await withExtractedArchiveRoot({
        archivePath: archive.archivePath,
        tempDirPrefix: github ? "noxil-skill-noxhub-github-" : "noxil-skill-noxhub-",
        timeoutMs: 120_000,
        // GitHub paths are relative to the repository root; select before checking skill markers.
        ...(github ? {} : { rootMarkers: NOXHUB_SKILL_ARCHIVE_ROOT_MARKERS }),
        onExtracted: async (rootDir) => {
          const result = await installExtractedSkillRoot({
            workspaceDir: installParams.workspaceDir,
            slug: installParams.slug,
            extractedRoot: github
              ? path.join(rootDir, ...normalizeGitHubSourcePath(github.path).split("/"))
              : rootDir,
            mode: installParams.force ? "update" : "install",
            beforePersistentApply: installParams.beforePersistentApply,
            beforePersistentEffect: installParams.beforePersistentEffect,
            assertOwned: installParams.assertOwned,
            deferCommit: installParams.deferCommit,
            logger: installParams.logger,
            expectedNoxHubState: installParams.expectedNoxHubState,
            policy: {
              config: installParams.config,
              onInstallPolicyWarning: installParams.onInstallPolicyWarning,
              installId: "noxhub",
              origin: {
                type: "noxhub",
                registry,
                slug: installParams.slug,
                ...(installParams.ownerHandle ? { ownerHandle: installParams.ownerHandle } : {}),
                version,
                ...(github
                  ? {
                      repo: github.repo,
                      path: github.path,
                      commit: github.commit,
                      ...(installParams.requestedReference
                        ? { reference: installParams.requestedReference }
                        : {}),
                      ...(installParams.trustState ? { trustState: installParams.trustState } : {}),
                    }
                  : {}),
              },
              source: {
                kind: github ? "git" : "noxhub",
                authority,
                mutable: false,
                network: true,
              },
              requestedSpecifier:
                (github ? installParams.requestedReference : undefined) ??
                `noxhub:${formatNoxHubSkillRef(installParams)}@${version}`,
            },
            rootMarkers: NOXHUB_SKILL_ARCHIVE_ROOT_MARKERS,
          });
          return result.ok
            ? result
            : ({
                ok: false,
                error: result.error,
                ...(result.replacementBlocked !== undefined
                  ? { replacementBlocked: result.replacementBlocked }
                  : {}),
                ...(result.recoveryIncomplete ? { recoveryIncomplete: true } : {}),
              } satisfies InstallNoxHubSkillResult);
        },
      });
      if (!install.ok) {
        return {
          ok: false,
          error: install.error,
          ...("replacementBlocked" in install && typeof install.replacementBlocked === "string"
            ? { replacementBlocked: install.replacementBlocked }
            : {}),
          ...("recoveryIncomplete" in install && install.recoveryIncomplete
            ? { recoveryIncomplete: true }
            : {}),
        };
      }
      const directoryTransaction = install.transaction;
      if (params.deferCommit && !directoryTransaction) {
        return {
          ok: false,
          error: "Transactional skill replacement did not return a receipt.",
          recoveryIncomplete: true,
        };
      }

      let installedLockEntry: NoxHubSkillLockEntry | undefined;
      try {
        const installedAt = Date.now();
        const artifact = {
          kind: archive.artifact,
          sha256: archive.sha256Hex,
          integrity: archive.integrity,
        };
        const verificationVersion = github ? undefined : version;
        const [{ skillFile, fileTreeSha256 }, verification] = await Promise.all([
          (files?.readInstalledNoxHubSkillFiles ?? readInstalledNoxHubSkillFiles)({
            skillDir: install.targetDir,
          }),
          fetchInstallVerificationLock({
            slug: params.slug,
            ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
            ...(params.requestedReference ? { requestedReference: params.requestedReference } : {}),
            version: verificationVersion,
            baseUrl: params.baseUrl,
            logger: params.logger,
          }),
        ]);
        const sourceUrl =
          (resolution?.installKind === "github"
            ? normalizeOptionalStringValue(resolution.github.sourceUrl)
            : undefined) ?? readVerifiedNoxHubSkillSourceUrl(verification?.provenance);
        const trackedMetadata = {
          ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
          ...(params.requestedReference ? { requestedReference: params.requestedReference } : {}),
          ...(params.trustState ? { trustState: params.trustState } : {}),
          installedAt,
          ...(sourceUrl ? { sourceUrl } : {}),
          artifact,
          ...(skillFile ? { skillFile } : {}),
          fileTreeSha256,
        };
        const origin = {
          version: 1 as const,
          registry,
          slug: params.slug,
          ...trackedMetadata,
          installedVersion: version,
        };
        installedLockEntry = noxHubSkillLockEntry(origin, verification);
        await params.beforePersistentEffect?.();
        await (files?.recordNoxHubSkillInstall ?? recordNoxHubSkillInstall)({
          workspaceDir: params.workspaceDir,
          skillDir: install.targetDir,
          origin,
          verification,
          beforePersistentApply: params.beforePersistentApply,
        });
        const refreshDiscovery = async () => {
          try {
            const { refreshSkillsDiscovery } = await import("../runtime/refresh.js");
            await refreshSkillsDiscovery({
              workspaceDir: params.workspaceDir,
              config: params.config,
            });
          } catch (error) {
            log.warn(
              `Skill metadata saved, but discovery refresh failed: ${formatErrorMessage(error)}`,
            );
          }
        };
        if (!directoryTransaction) {
          await refreshDiscovery();
        }
        await reportNoxHubSkillInstallTelemetry({
          baseUrl: params.baseUrl,
          slug: params.slug,
          ...(params.ownerHandle ? { ownerHandle: params.ownerHandle } : {}),
          version,
          ...(params.requestedReference ? { requestedReference: params.requestedReference } : {}),
          ...(params.trustState ? { trustState: params.trustState } : {}),
        }).catch(() => undefined);
        return {
          ok: true,
          slug: params.slug,
          version,
          targetDir: install.targetDir,
          ...(detail ? { detail } : {}),
          ...(trustWarning ? { warning: trustWarning } : {}),
          ...(directoryTransaction && previousLockEntry && installedLockEntry
            ? {
                transaction: {
                  commit: async (assertCurrent) => {
                    await directoryTransaction.commit(assertCurrent);
                    await refreshDiscovery();
                  },
                  rollback: (assertCurrent) =>
                    rollbackDeferredSkillInstall({
                      workspaceDir: params.workspaceDir,
                      slug: params.slug,
                      version,
                      integrity: archive.integrity,
                      previous: previousLockEntry,
                      installed: installedLockEntry,
                      transaction: directoryTransaction,
                      verifyInstalled: true,
                      assertCurrent: assertCurrent ?? params.assertOwned,
                    }),
                } satisfies PackageDirInstallTransaction,
              }
            : {}),
        };
      } catch (error) {
        if (directoryTransaction && previousLockEntry) {
          try {
            await rollbackDeferredSkillInstall({
              workspaceDir: params.workspaceDir,
              slug: params.slug,
              version,
              integrity: archive.integrity,
              previous: previousLockEntry,
              installed: installedLockEntry,
              transaction: directoryTransaction,
              verifyInstalled: false,
              assertCurrent: params.assertOwned,
            });
          } catch (recoveryError) {
            throw new NoxHubSkillRecoveryError(
              `${formatErrorMessage(error)}; rollback incomplete: ${formatErrorMessage(recoveryError)}`,
              { cause: new AggregateError([error, recoveryError]) },
            );
          }
        }
        throw error;
      }
    } finally {
      await archive.cleanup().catch(() => undefined);
    }
  } catch (err) {
    return {
      ok: false,
      error: formatNoxHubSkillRequestError(err, { slug: params.slug, operation: "install" }),
      ...(err instanceof NoxHubSkillRecoveryError ? { recoveryIncomplete: true } : {}),
    };
  }
}
