import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { replaceFileAtomic } from "@openclaw/fs-safe/atomic";
import { hasNonEmptyString, stableStringify } from "@noxil/normalization-core";
import { normalizeOptionalString as normalizeOptionalStringValue } from "@noxil/normalization-core/string-coerce";
import {
  getAgentWorkspaceAccess,
  WorkspaceAccessUnavailableError,
} from "../../agents/workspace-access.js";
import {
  NOXHUB_SKILLS_SH_REF_PREFIX,
  NOXHUB_SKILLS_SH_TRUST_STATE,
  type NoxHubSkillsShTrustState,
} from "../../infra/noxhub-skills.js";
import { sha256Hex } from "../../infra/crypto-digest.js";
import { formatErrorMessage, hasErrnoCode } from "../../infra/errors.js";
import { pathExists, statRegularFile } from "../../infra/fs-safe.js";
import {
  JsonFileReadError,
  readJson,
  readJsonIfExists,
  tryReadJson,
  writeJson,
} from "../../infra/json-files.js";
import {
  normalizeTrackedSkillSlug,
  resolveWorkspaceSkillInstallDir,
  validateRequestedSkillSlug,
} from "./install-paths.js";
import { digestNoxHubSkillTree } from "./skill-tree-digest.js";
import type {
  WorkspaceSkillLifecycle,
  NoxHubSkillDownloadedArtifactLock,
  NoxHubSkillFileLock,
  NoxHubSkillOrigin,
  NoxHubSkillLockEntry,
  NoxHubSkillsLockfile,
  NoxHubSkillRef,
} from "./workspace-types.js";

export type {
  NoxHubSkillDownloadedArtifactLock,
  NoxHubSkillFileLock,
  NoxHubSkillVerificationLock,
  NoxHubSkillsLockfile,
  NoxHubSkillRef,
} from "./workspace-types.js";

export { normalizeOptionalStringValue };

const DOT_DIR = ".noxhub";
const NOXHUB_OWNER_HANDLE_PATTERN = /^[a-z0-9](?:[a-z0-9._-]{0,38}[a-z0-9])?$/;
const GITHUB_OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const GITHUB_REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

export type NoxHubSkillsLockfileStatusRead =
  | { kind: "found"; lock: NoxHubSkillsLockfile; path: string }
  | { kind: "missing" }
  | { kind: "malformed"; path: string; error: string };

type StrictOriginReadResult =
  | { kind: "found"; origin: NoxHubSkillOrigin; path: string }
  | { kind: "missing" }
  | { kind: "malformed"; path: string; error: string };

function normalizeNoxHubOwnerHandle(raw: string): string {
  const ownerHandle = raw.trim().toLowerCase();
  if (!NOXHUB_OWNER_HANDLE_PATTERN.test(ownerHandle)) {
    throw new Error(`Invalid NoxHub owner handle: ${raw}`);
  }
  return ownerHandle;
}

export function parseRequestedNoxHubSkillRef(raw: string): NoxHubSkillRef {
  const value = raw.trim();
  if (value.startsWith("skills-sh/")) {
    throw new Error(`Invalid skills.sh skill reference: ${raw}`);
  }
  if (value.startsWith(NOXHUB_SKILLS_SH_REF_PREFIX)) {
    const parts = value.slice(NOXHUB_SKILLS_SH_REF_PREFIX.length).split("/");
    if (parts.length !== 3) {
      throw new Error(`Invalid skills.sh skill reference: ${raw}`);
    }
    const [owner, repo, slug] = parts;
    if (
      !owner ||
      !repo ||
      !slug ||
      !GITHUB_OWNER_PATTERN.test(owner) ||
      !GITHUB_REPO_PATTERN.test(repo) ||
      repo === "." ||
      repo === ".."
    ) {
      throw new Error(`Invalid skills.sh skill reference: ${raw}`);
    }
    return {
      slug: validateRequestedSkillSlug(slug),
      requestedReference: value,
      trustState: NOXHUB_SKILLS_SH_TRUST_STATE,
    };
  }
  if (!value.startsWith("@")) {
    return { slug: validateRequestedSkillSlug(value) };
  }
  const parts = value.slice(1).split("/");
  if (parts.length !== 2) {
    throw new Error(`Invalid NoxHub skill reference: ${raw}`);
  }
  const [owner, slug] = parts;
  if (!owner || !slug) {
    throw new Error(`Invalid NoxHub skill reference: ${raw}`);
  }
  return {
    ownerHandle: normalizeNoxHubOwnerHandle(owner),
    slug: validateRequestedSkillSlug(slug),
  };
}

export function formatNoxHubSkillRef(ref: NoxHubSkillRef): string {
  return ref.ownerHandle ? `@${ref.ownerHandle}/${ref.slug}` : ref.slug;
}

export function describeNoxHubSkillRefMismatch(
  requested: NoxHubSkillRef,
  tracked: Pick<NoxHubSkillRef, "ownerHandle" | "requestedReference">,
): string | undefined {
  const { slug } = requested;
  if (requested.ownerHandle && tracked.ownerHandle !== requested.ownerHandle) {
    const trackedRef = formatNoxHubSkillRef({ slug, ownerHandle: tracked.ownerHandle });
    return `Skill "${slug}" is tracked as ${trackedRef}, not @${requested.ownerHandle}/${slug}.`;
  }
  if (requested.requestedReference && tracked.requestedReference !== requested.requestedReference) {
    return `Skill "${slug}" is not tracked from ${requested.requestedReference}.`;
  }
  return undefined;
}

export function normalizeStoredRegistry(registry: string): string {
  const trimmed = registry.trim();
  return trimmed.replace(/\/+$/, "") || trimmed;
}

export function normalizeGitHubCommitSegment(raw: unknown): string | undefined {
  const commit = normalizeOptionalStringValue(raw);
  return commit && /^[0-9a-f]{40}$/i.test(commit) ? commit : undefined;
}

export function normalizeDownloadedArtifactLock(
  raw: unknown,
): NoxHubSkillDownloadedArtifactLock | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const candidate = raw as Partial<NoxHubSkillDownloadedArtifactLock>;
  if (
    (candidate.kind === "archive" || candidate.kind === "clawpack") &&
    hasNonEmptyString(candidate.sha256) &&
    hasNonEmptyString(candidate.integrity)
  ) {
    return { kind: candidate.kind, sha256: candidate.sha256, integrity: candidate.integrity };
  }
  return undefined;
}

export function normalizeSkillFileLock(raw: unknown): NoxHubSkillFileLock | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }
  const candidate = raw as Partial<NoxHubSkillFileLock>;
  return hasNonEmptyString(candidate.path) && hasNonEmptyString(candidate.sha256)
    ? { path: candidate.path, sha256: candidate.sha256 }
    : undefined;
}

function normalizeNoxHubSkillOrigin(
  raw: Partial<NoxHubSkillOrigin> | null,
): NoxHubSkillOrigin | null {
  if (
    raw?.version !== 1 ||
    !hasNonEmptyString(raw.registry) ||
    !hasNonEmptyString(raw.slug) ||
    !hasNonEmptyString(raw.installedVersion) ||
    typeof raw.installedAt !== "number"
  ) {
    return null;
  }
  const sourceUrl = normalizeOptionalStringValue(raw.sourceUrl);
  const ownerHandleRaw = normalizeOptionalStringValue(raw.ownerHandle);
  let ownerHandle: string | undefined;
  if (ownerHandleRaw) {
    try {
      ownerHandle = normalizeNoxHubOwnerHandle(ownerHandleRaw);
    } catch {
      return null;
    }
  }
  const requestedReferenceRaw = normalizeOptionalStringValue(raw.requestedReference);
  let requestedReference: string | undefined;
  let trustState: NoxHubSkillsShTrustState | undefined;
  if (requestedReferenceRaw) {
    try {
      const parsed = parseRequestedNoxHubSkillRef(requestedReferenceRaw);
      if (!parsed.requestedReference || parsed.slug !== raw.slug) {
        return null;
      }
      requestedReference = parsed.requestedReference;
      const rawTrustState = normalizeOptionalStringValue(raw.trustState);
      if (rawTrustState !== NOXHUB_SKILLS_SH_TRUST_STATE) {
        return null;
      }
      trustState = NOXHUB_SKILLS_SH_TRUST_STATE;
    } catch {
      return null;
    }
  } else if (raw.trustState !== undefined) {
    return null;
  }
  const artifact = normalizeDownloadedArtifactLock(raw.artifact);
  const skillFile = normalizeSkillFileLock(raw.skillFile);
  const fileTreeSha256 = normalizeOptionalStringValue(raw.fileTreeSha256);
  return {
    version: 1,
    registry: normalizeStoredRegistry(raw.registry),
    slug: raw.slug,
    ...(ownerHandle ? { ownerHandle } : {}),
    ...(requestedReference ? { requestedReference } : {}),
    ...(trustState ? { trustState } : {}),
    installedVersion: raw.installedVersion,
    installedAt: raw.installedAt,
    ...(sourceUrl ? { sourceUrl } : {}),
    ...(artifact ? { artifact } : {}),
    ...(skillFile ? { skillFile } : {}),
    ...(fileTreeSha256 ? { fileTreeSha256 } : {}),
  };
}

function parseNoxHubSkillsLockfile(
  raw: Partial<NoxHubSkillsLockfile> | null,
): NoxHubSkillsLockfile {
  if (raw?.version !== 1 || !raw.skills || typeof raw.skills !== "object") {
    throw new Error("expected version 1 lockfile with skills");
  }
  return { version: 1, skills: raw.skills };
}

export async function readNoxHubSkillsLockfile(
  workspaceDir: Parameters<WorkspaceSkillLifecycle["readNoxHubSkillsLockfile"]>[0],
): Promise<NoxHubSkillsLockfile> {
  const candidate = path.join(workspaceDir, DOT_DIR, "lock.json");
  try {
    // Missing metadata is normal before installation. Leave present-file races
    // and uncertain paths to the strict reader, including its error diagnostics.
    if (!(await statRegularFile(candidate).catch(() => undefined))?.missing) {
      return parseNoxHubSkillsLockfile(await readJson<Partial<NoxHubSkillsLockfile>>(candidate));
    }
  } catch (err) {
    if (!(err instanceof JsonFileReadError && hasErrnoCode(err.cause, "ENOENT"))) {
      throw new Error(
        `Malformed workspace NoxHub lockfile at ${candidate}: ${formatErrorMessage(err)}. Repair or restore it before retrying.`,
        { cause: err },
      );
    }
  }
  return { version: 1, skills: {} };
}

async function writeNoxHubTrackingJson(
  filePath: string,
  value: NoxHubSkillsLockfile | NoxHubSkillOrigin,
  assertCurrent?: () => void,
  onDestinationState?: () => void,
): Promise<void> {
  assertCurrent?.();
  await replaceFileAtomic({
    allowDrvfsRenameRecovery: true,
    filePath,
    content: `${JSON.stringify(value, null, 2)}\n`,
    mode: 0o600,
    dirMode: 0o777 & ~process.umask(),
    copyFallbackOnPermissionError: true,
    syncTempFile: true,
    syncParentDir: true,
    assertBeforeMutation: assertCurrent,
    onDestinationState,
  });
}

async function writeNoxHubSkillsLockfile(
  workspaceDir: string,
  lockfile: NoxHubSkillsLockfile,
  beforePersistentApply?: () => void,
): Promise<void> {
  const filePath = path.join(workspaceDir, DOT_DIR, "lock.json");
  if (beforePersistentApply) {
    await writeNoxHubTrackingJson(filePath, lockfile, beforePersistentApply);
    return;
  }
  await writeJson(filePath, lockfile, {
    trailingNewline: true,
  });
}

function readJsonIfExistsSync(
  candidate: string,
): { exists: false } | { exists: true; value: unknown } {
  try {
    return { exists: true, value: JSON.parse(fsSync.readFileSync(candidate, "utf8")) };
  } catch (err) {
    if (hasErrnoCode(err, "ENOENT")) {
      return { exists: false };
    }
    throw err;
  }
}

export function readNoxHubSkillsLockfileStatusSync(
  workspaceDir: string,
): NoxHubSkillsLockfileStatusRead {
  const candidate = path.join(workspaceDir, DOT_DIR, "lock.json");
  try {
    const read = readJsonIfExistsSync(candidate);
    if (read.exists) {
      return {
        kind: "found",
        path: candidate,
        lock: parseNoxHubSkillsLockfile(read.value as Partial<NoxHubSkillsLockfile>),
      };
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

function originResult(
  raw: Partial<NoxHubSkillOrigin> | null,
  candidate: string,
): StrictOriginReadResult {
  const origin = normalizeNoxHubSkillOrigin(raw);
  return origin
    ? { kind: "found", origin, path: candidate }
    : {
        kind: "malformed",
        path: candidate,
        error: "expected version 1 origin with registry, slug, installedVersion, and installedAt",
      };
}

export async function readNoxHubSkillOrigin(skillDir: string): Promise<NoxHubSkillOrigin | null> {
  try {
    return normalizeNoxHubSkillOrigin(
      await tryReadJson<Partial<NoxHubSkillOrigin>>(path.join(skillDir, DOT_DIR, "origin.json")),
    );
  } catch {
    return null;
  }
}

export function readNoxHubSkillOriginStatusSync(skillDir: string): StrictOriginReadResult {
  const candidate = path.join(skillDir, DOT_DIR, "origin.json");
  try {
    const read = readJsonIfExistsSync(candidate);
    if (read.exists) {
      return originResult(read.value as Partial<NoxHubSkillOrigin>, candidate);
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

export async function readNoxHubSkillOriginStrict(
  skillDir: string,
): Promise<StrictOriginReadResult> {
  const candidate = path.join(skillDir, DOT_DIR, "origin.json");
  try {
    const raw = await readJsonIfExists<Partial<NoxHubSkillOrigin>>(candidate);
    if (raw) {
      return originResult(raw, candidate);
    }
  } catch (err) {
    return { kind: "malformed", path: candidate, error: formatErrorMessage(err) };
  }
  return { kind: "missing" };
}

async function writeNoxHubSkillOrigin(
  skillDir: string,
  origin: NoxHubSkillOrigin,
  beforePersistentApply?: () => void,
): Promise<void> {
  const filePath = path.join(skillDir, DOT_DIR, "origin.json");
  if (beforePersistentApply) {
    await writeNoxHubTrackingJson(filePath, origin, beforePersistentApply);
    return;
  }
  await writeJson(filePath, origin, { trailingNewline: true });
}

async function readInstalledSkillFileLock(
  skillDir: string,
): Promise<NoxHubSkillFileLock | undefined> {
  const { NOXHUB_SKILL_ARCHIVE_ROOT_MARKERS } = await import("./archive-install.js");
  for (const marker of NOXHUB_SKILL_ARCHIVE_ROOT_MARKERS) {
    try {
      return { path: marker, sha256: sha256Hex(await fs.readFile(path.join(skillDir, marker))) };
    } catch {
      continue;
    }
  }
  return undefined;
}

/** Finalize native tracking beside the installed files, preserving other tracked skills. */
export function noxHubSkillLockEntry(
  origin: NoxHubSkillOrigin,
  verification?: NoxHubSkillLockEntry["verification"],
): NoxHubSkillLockEntry {
  return {
    version: origin.installedVersion,
    registry: origin.registry,
    installedAt: origin.installedAt,
    ...(origin.ownerHandle ? { ownerHandle: origin.ownerHandle } : {}),
    ...(origin.requestedReference ? { requestedReference: origin.requestedReference } : {}),
    ...(origin.trustState ? { trustState: origin.trustState } : {}),
    ...(origin.sourceUrl ? { sourceUrl: origin.sourceUrl } : {}),
    ...(origin.artifact ? { artifact: origin.artifact } : {}),
    ...(origin.skillFile ? { skillFile: origin.skillFile } : {}),
    ...(origin.fileTreeSha256 ? { fileTreeSha256: origin.fileTreeSha256 } : {}),
    ...(verification ? { verification } : {}),
  };
}

export async function recordNoxHubSkillInstall(
  params: Parameters<WorkspaceSkillLifecycle["recordNoxHubSkillInstall"]>[0],
): Promise<void> {
  const { origin, verification } = params;
  await writeNoxHubSkillOrigin(params.skillDir, origin, params.beforePersistentApply);
  const lock = await readNoxHubSkillsLockfile(params.workspaceDir);
  lock.skills[origin.slug] = noxHubSkillLockEntry(origin, verification);
  await writeNoxHubSkillsLockfile(params.workspaceDir, lock, params.beforePersistentApply);
}

export async function replaceNoxHubSkillLockEntryExpected(params: {
  workspaceDir: string;
  slug: string;
  expected: NoxHubSkillLockEntry;
  replacement: NoxHubSkillLockEntry;
  assertCurrent?: () => void;
}): Promise<void> {
  const current = readNoxHubSkillsLockfileStatusSync(params.workspaceDir);
  if (
    current.kind !== "found" ||
    stableStringify(current.lock.skills[params.slug]) !== stableStringify(params.expected)
  ) {
    throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
  }
  const next: NoxHubSkillsLockfile = {
    ...current.lock,
    skills: { ...current.lock.skills, [params.slug]: params.replacement },
  };
  let destinationMutated = false;
  const assertBeforeMutation = () => {
    params.assertCurrent?.();
    // Copy fallback owns the replacement after removing the original.
    if (destinationMutated) {
      return;
    }
    const latest = readNoxHubSkillsLockfileStatusSync(params.workspaceDir);
    if (latest.kind !== "found" || stableStringify(latest.lock) !== stableStringify(current.lock)) {
      throw new Error(`Skill ${JSON.stringify(params.slug)} tracking changed during rollback.`);
    }
  };
  await writeNoxHubTrackingJson(
    path.join(params.workspaceDir, DOT_DIR, "lock.json"),
    next,
    assertBeforeMutation,
    () => {
      destinationMutated = true;
    },
  );
}

export function resolveWorkspaceNoxHubSkills(workspaceDir: string) {
  const access = getAgentWorkspaceAccess(workspaceDir, "loadSkills");
  if (access && !access.noxHubSkills) {
    throw new WorkspaceAccessUnavailableError("Remote workspace NoxHub tracking is unavailable");
  }
  return access?.noxHubSkills;
}

export async function readTrackedNoxHubSkillSlugs(workspaceDir: string): Promise<string[]> {
  const tracking = resolveWorkspaceNoxHubSkills(workspaceDir);
  const lock = await (tracking?.readNoxHubSkillsLockfile ?? readNoxHubSkillsLockfile)(
    workspaceDir,
  );
  return Object.keys(lock.skills).toSorted();
}

export async function untrackNoxHubSkill(
  workspaceDir: string,
  slug: string,
  beforePersistentApply?: () => void,
  beforeRollback = beforePersistentApply,
  authorizeMutation?: (phase: "apply" | "rollback") => Promise<void>,
): Promise<() => Promise<void>> {
  const trackedSlug = normalizeTrackedSkillSlug(slug);
  // Remote authorization can wait; read current tracking only after it returns.
  if (authorizeMutation) {
    await authorizeMutation("apply");
  }
  const lock = await readNoxHubSkillsLockfile(workspaceDir);
  const previous = lock.skills[trackedSlug];
  if (!previous) {
    return async () => undefined;
  }
  // Revalidate live authority at each mutation after asynchronous staging.
  const writeLock = (value: NoxHubSkillsLockfile, assertCurrent = beforePersistentApply) =>
    writeNoxHubTrackingJson(path.join(workspaceDir, DOT_DIR, "lock.json"), value, assertCurrent);
  delete lock.skills[trackedSlug];
  await writeLock(lock);
  return async () => {
    if (authorizeMutation) {
      await authorizeMutation("rollback");
    }
    const current = await readNoxHubSkillsLockfile(workspaceDir);
    if (current.skills[trackedSlug]) {
      throw new Error(`Skill ${JSON.stringify(trackedSlug)} was retracked during rollback.`);
    }
    current.skills[trackedSlug] = previous;
    await writeLock(current, beforeRollback);
  };
}

/** Check the native target and tracking before acquiring an archive. */
export async function assertNoxHubSkillInstallState(
  params: Parameters<WorkspaceSkillLifecycle["assertNoxHubSkillInstallState"]>[0],
): Promise<void> {
  const targetDir = resolveWorkspaceSkillInstallDir(params.workspaceDir, params.slug);
  if (!params.force && (await pathExists(targetDir))) {
    throw new Error(`Skill already exists at ${targetDir}. Re-run with force/update.`);
  }
  // Reread at publication too, retaining skills tracked during download.
  await readNoxHubSkillsLockfile(params.workspaceDir);
}

export async function readInstalledNoxHubSkillFiles(
  params: Parameters<WorkspaceSkillLifecycle["readInstalledNoxHubSkillFiles"]>[0],
): Promise<{ fileTreeSha256: string; skillFile?: NoxHubSkillFileLock }> {
  const fileTreeSha256 = await digestNoxHubSkillTree(params.skillDir);
  const skillFile = await readInstalledSkillFileLock(params.skillDir);
  return { fileTreeSha256, ...(skillFile ? { skillFile } : {}) };
}
