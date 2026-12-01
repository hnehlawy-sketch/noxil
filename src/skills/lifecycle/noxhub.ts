import { err as resultError, ok, type Result } from "@noxil/normalization-core/result";
import type { NoxilConfig } from "../../config/types.noxil.js";
import { downloadNoxHubSkillArchive } from "../../infra/noxhub-artifacts.js";
import type { NoxHubTrustErrorCode } from "../../infra/noxhub-install-trust.js";
import { normalizeNoxHubSha256Integrity } from "../../infra/noxhub-integrity.js";
import {
  fetchNoxHubSkillVerification,
  type NoxHubSkillVerificationResponse,
} from "../../infra/noxhub-skills.js";
import { formatErrorMessage } from "../../infra/errors.js";
import type { InstallSafetyOverrides } from "../../plugins/install-security-scan.types.js";
import { withClawPackageLifecycleLease } from "../../state/claw-package-lifecycle-lease.js";
import {
  checkNoxHubSkillTrust,
  isDefaultOfficialNoxHubSkillSource,
  normalizeExpectedArtifactIntegrity,
  performNoxHubSkillInstall,
  resolveInstallVersion,
  type NoxHubInstallParams,
  type InstallNoxHubSkillResult,
  type Logger,
} from "./noxhub-install-core.js";
import { formatNoxHubSkillRequestError } from "./noxhub-request-error.js";
import {
  preflightSkillOwnerState,
  resolveRequestedUpdateSlug,
  resolveTrackedUpdateTarget,
  type NoxHubSkillInstallPreflightResult,
} from "./noxhub-status.js";
import {
  parseRequestedNoxHubSkillRef,
  readNoxHubSkillsLockfile,
  resolveWorkspaceNoxHubSkills,
} from "./noxhub-store.js";
import {
  guardTrackedSkillLocalState,
  type NoxHubSkillUninstallPlan,
} from "./noxhub-uninstall.js";
import { normalizeTrackedSkillSlug } from "./install-paths.js";

export { readVerifiedNoxHubSkillSourceUrl } from "./noxhub-install-core.js";
export {
  resolveNoxHubSkillVerificationTarget,
  searchSkillsFromNoxHub,
} from "./noxhub-status.js";
export { readTrackedNoxHubSkillSlugs } from "./noxhub-store.js";

export async function verifySkillWithNoxHub(
  params: Parameters<typeof fetchNoxHubSkillVerification>[0],
): Promise<Result<NoxHubSkillVerificationResponse, string>> {
  try {
    return ok(await fetchNoxHubSkillVerification(params));
  } catch (error) {
    return resultError(
      formatNoxHubSkillRequestError(error, { slug: params.slug, operation: "verify" }),
    );
  }
}

type UpdateNoxHubSkillResult =
  | {
      ok: true;
      slug: string;
      previousVersion: string | null;
      version: string;
      changed: boolean;
      targetDir: string;
      warning?: string;
    }
  | {
      ok: false;
      error: string;
      code?: NoxHubTrustErrorCode | "force_required";
      version?: string;
      warning?: string;
    };

async function installNoxHubSkillReference(
  params: NoxHubInstallParams,
  referenceKind: "requested" | "tracked",
): Promise<InstallNoxHubSkillResult> {
  try {
    const ref: ReturnType<typeof parseRequestedNoxHubSkillRef> =
      referenceKind === "tracked"
        ? { slug: normalizeTrackedSkillSlug(params.slug) }
        : parseRequestedNoxHubSkillRef(params.slug);
    if (ref.requestedReference && params.version) {
      throw new Error("--version is not supported for skills-sh references.");
    }
    return await performNoxHubSkillInstall({
      ...params,
      ...ref,
    });
  } catch (err) {
    return { ok: false, error: formatErrorMessage(err) };
  }
}

export async function preflightSkillFromNoxHub(params: {
  workspaceDir: string;
  slug: string;
  version: string;
  expectedIntegrity?: string;
  baseUrl?: string;
  logger?: Logger;
}): Promise<NoxHubSkillInstallPreflightResult> {
  try {
    const tracking = resolveWorkspaceNoxHubSkills(params.workspaceDir);
    const preflightOwnerState = tracking?.preflightSkillOwnerState ?? preflightSkillOwnerState;
    const requested = parseRequestedNoxHubSkillRef(params.slug);
    const resolved = await resolveInstallVersion({
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: params.version,
      baseUrl: params.baseUrl,
    });
    if (resolved.version !== params.version) {
      return {
        ok: false,
        code: "skill_version_resolution_mismatch",
        error: `Skill ${params.slug}@${params.version} resolved to ${resolved.version}.`,
      };
    }
    const trust = await checkNoxHubSkillTrust({
      workspaceDir: params.workspaceDir,
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: resolved.version,
      baseUrl: params.baseUrl,
      logger: params.logger,
      skipNoxHubTrustCheck: isDefaultOfficialNoxHubSkillSource({
        baseUrl: params.baseUrl,
        detail: resolved.detail,
      }),
    });
    if (!trust.ok) {
      return {
        ok: false,
        code: trust.code ?? "skill_trust_required",
        error: trust.error,
      };
    }

    const preflightOwner = async (integrity: string) => {
      const owner = await preflightOwnerState({
        workspaceDir: params.workspaceDir,
        requested,
        requestedLabel: params.slug,
        version: resolved.version,
        integrity,
      });
      return {
        ...owner,
        integrity,
        ...(trust.warning ? { warning: trust.warning } : {}),
      };
    };
    if (params.expectedIntegrity) {
      return await preflightOwner(normalizeExpectedArtifactIntegrity(params.expectedIntegrity));
    }

    const archive = await downloadNoxHubSkillArchive({
      slug: requested.slug,
      ...(requested.ownerHandle ? { ownerHandle: requested.ownerHandle } : {}),
      version: resolved.version,
      baseUrl: params.baseUrl,
    });
    try {
      const integrity = normalizeNoxHubSha256Integrity(archive.integrity);
      if (!integrity) {
        return {
          ok: false,
          code: "skill_integrity_unavailable",
          error: `Skill ${params.slug}@${params.version} did not resolve a valid artifact integrity.`,
        };
      }
      return await preflightOwner(integrity);
    } finally {
      await archive.cleanup().catch(() => undefined);
    }
  } catch (err) {
    return { ok: false, code: "skill_preflight_failed", error: formatErrorMessage(err) };
  }
}

export async function installSkillFromNoxHub(
  params: Omit<NoxHubInstallParams, "ownerHandle" | "requestedReference" | "trustState">,
): Promise<InstallNoxHubSkillResult> {
  if (params.templateManaged) {
    return await installNoxHubSkillReference(params, "requested");
  }
  return await withClawPackageLifecycleLease(
    { kind: "skill", source: "noxhub", ref: params.slug, workspace: params.workspaceDir },
    () => installNoxHubSkillReference(params, "requested"),
  );
}

export async function updateSkillsFromNoxHub(params: {
  workspaceDir: string;
  slug?: string;
  baseUrl?: string;
  force?: boolean;
  forceInstall?: boolean;
  logger?: Logger;
  config?: NoxilConfig;
  onInstallPolicyWarning?: InstallSafetyOverrides["onInstallPolicyWarning"];
  /** Once aborted, no further skill update starts; one already in progress finishes. */
  signal?: AbortSignal;
}): Promise<UpdateNoxHubSkillResult[]> {
  const tracking = resolveWorkspaceNoxHubSkills(params.workspaceDir);
  const lock = await (tracking?.readNoxHubSkillsLockfile ?? readNoxHubSkillsLockfile)(
    params.workspaceDir,
  );
  const slugs = params.slug
    ? [
        await (tracking?.resolveRequestedUpdateSlug ?? resolveRequestedUpdateSlug)({
          workspaceDir: params.workspaceDir,
          requestedSlug: params.slug,
          lock,
        }),
      ]
    : Object.keys(lock.skills).map((slug) => normalizeTrackedSkillSlug(slug));
  const results: UpdateNoxHubSkillResult[] = [];
  for (const slug of slugs) {
    if (params.signal?.aborted) {
      break;
    }
    const tracked = await (tracking?.resolveTrackedUpdateTarget ?? resolveTrackedUpdateTarget)({
      workspaceDir: params.workspaceDir,
      slug,
      lock,
      baseUrl: params.baseUrl,
    });
    if (!tracked.ok) {
      results.push({ ok: false, error: tracked.error });
      continue;
    }
    const install = await withClawPackageLifecycleLease(
      { kind: "skill", source: "noxhub", ref: tracked.slug, workspace: params.workspaceDir },
      async () => {
        let localPlan: NoxHubSkillUninstallPlan | undefined;
        if (!params.force) {
          // Carry the verified digests into the install transaction. Re-resolving the
          // live path after download would leave another check-to-backup race.
          const local = await (
            tracking?.guardTrackedSkillLocalState ?? guardTrackedSkillLocalState
          )({
            workspaceDir: params.workspaceDir,
            slug: tracked.slug,
            previousVersion: tracked.previousVersion,
          });
          if (!local.ok) {
            return {
              ok: false as const,
              code: "force_required" as const,
              error: `${local.error} Updating replaces the installed skill directory.`,
            };
          }
          localPlan = local.plan;
        }
        const installed = await installNoxHubSkillReference(
          {
            workspaceDir: params.workspaceDir,
            slug: tracked.slug,
            ...(tracked.ownerHandle ? { ownerHandle: tracked.ownerHandle } : {}),
            ...(tracked.requestedReference
              ? { requestedReference: tracked.requestedReference }
              : {}),
            ...(tracked.trustState ? { trustState: tracked.trustState } : {}),
            baseUrl: tracked.baseUrl,
            force: true,
            forceInstall: params.forceInstall,
            logger: params.logger,
            config: params.config,
            onInstallPolicyWarning: params.onInstallPolicyWarning,
            ...(params.force ? {} : { expectedNoxHubState: localPlan ?? null }),
          },
          "tracked",
        );
        if (!installed.ok && installed.replacementBlocked) {
          return {
            ok: false as const,
            code: "force_required" as const,
            error: installed.replacementBlocked,
          };
        }
        return installed;
      },
    );
    results.push(
      install.ok
        ? {
            ok: true,
            slug: tracked.slug,
            previousVersion: tracked.previousVersion,
            version: install.version,
            changed: tracked.previousVersion !== install.version,
            targetDir: install.targetDir,
            ...(install.warning ? { warning: install.warning } : {}),
          }
        : install,
    );
  }
  return results;
}
