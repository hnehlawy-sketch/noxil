/** File-host lifecycle contracts shared by local operations and remote workspace adapters. */
import type { ArchiveLogger } from "../../infra/archive.js";
import type { NoxHubDownloadResult } from "../../infra/noxhub-artifacts.js";
import type {
  NoxHubSkillVerificationResponse,
  NoxHubSkillsShTrustState,
} from "../../infra/noxhub-skills.js";
import type { PackageDirInstallTransaction } from "../../infra/install-package-dir.js";
import type {
  PluginHookSkillArtifact,
  PluginHookSkillChangedEvent,
} from "../../plugins/hook-skill.types.js";
import type { SkillInstallSpec, SkillsInstallPreferences } from "../types.js";
import type { SkillInstallResult } from "./install-types.js";
import type { NoxHubSkillFileState } from "./skill-tree-digest.js";

/** Result shape for installing a skill archive into a workspace skills dir. */
export type SkillArchiveInstallResult =
  | { ok: true; targetDir: string; transaction?: PackageDirInstallTransaction }
  | {
      ok: false;
      error: string;
      failureKind: SkillArchiveInstallFailureKind;
      replacementBlocked?: string;
      recoveryIncomplete?: boolean;
    };

export type SkillArchiveInstallFailureKind = "invalid-request" | "unavailable";

export type SkillRootInstallFiles = {
  workspaceDir: string;
  slug: string;
  extractedRoot: string;
  mode: "install" | "update";
  timeoutMs?: number;
  logger?: ArchiveLogger;
  rootMarkers?: readonly string[];
  /** Revalidate the caller at the workspace host's final filesystem publication. */
  beforePersistentApply?: () => void;
  /** Keep a deferred replacement bound to its current package lifecycle owner. */
  assertOwned?: () => void;
  /** Undefined skips the native update guard; null means the install was absent. */
  expectedNoxHubState?: NoxHubSkillFileState | null;
  /** Retain the previous directory until the package install settles. */
  deferCommit?: boolean;
};

export type SkillRootApplyResult =
  | {
      ok: true;
      targetDir: string;
      mode: "install" | "update";
      before?: PluginHookSkillArtifact;
      after?: PluginHookSkillArtifact;
      transaction?: PackageDirInstallTransaction;
    }
  | Extract<SkillArchiveInstallResult, { ok: false }>;

export type NoxHubSkillDownloadedArtifactLock = {
  kind: NoxHubDownloadResult["artifact"];
  sha256: string;
  integrity: string;
};

export type NoxHubSkillFileLock = {
  path: string;
  sha256: string;
};

export type NoxHubSkillVerificationLock = {
  schema: NoxHubSkillVerificationResponse["schema"];
  ok: boolean;
  decision: NoxHubSkillVerificationResponse["decision"];
  reasons: string[];
  card?: unknown;
  artifact?: unknown;
  provenance?: unknown;
  security?: unknown;
  signature?: unknown;
};

export type NoxHubSkillLockEntry = Omit<
  NoxHubSkillOrigin,
  "version" | "slug" | "installedVersion" | "registry"
> & {
  version: string;
  registry?: string;
  verification?: NoxHubSkillVerificationLock;
};

export type NoxHubSkillOrigin = NoxHubSkillRef & {
  version: 1;
  registry: string;
  installedVersion: string;
  installedAt: number;
  sourceUrl?: string;
  artifact?: NoxHubSkillDownloadedArtifactLock;
  skillFile?: NoxHubSkillFileLock;
  fileTreeSha256?: string;
};

export type NoxHubSkillsLockfile = {
  version: 1;
  skills: Record<string, NoxHubSkillLockEntry>;
};

export type NoxHubSkillRef = {
  slug: string;
  ownerHandle?: string;
  requestedReference?: string;
  trustState?: NoxHubSkillsShTrustState;
};

export type NoxHubSkillVerificationSelector = "installed-version" | "version" | "tag" | "latest";

export type NoxHubSkillVerificationTargetResult =
  | (NoxHubSkillRef & {
      ok: true;
      baseUrl: string;
      version: string | undefined;
      tag: string | undefined;
      resolution: {
        source: "installed" | "registry";
        selector: NoxHubSkillVerificationSelector;
        registry: string;
        skillDir: string | undefined;
        installedVersion: string | undefined;
      };
    })
  | { ok: false; error: string };

export type NoxHubSkillInstallPreflightResult =
  | { ok: true; action: "install" | "reuse"; integrity: string; warning?: string }
  | { ok: false; code: string; error: string; integrity?: string; warning?: string };

export type TrackedUpdateTarget =
  | (NoxHubSkillRef & {
      ok: true;
      baseUrl?: string;
      previousVersion: string | null;
    })
  | { ok: false; slug: string; error: string };

export type NoxHubSkillUninstallPlan = NoxHubSkillFileState & {
  workspaceDir: string;
  // Replan from the registry identity so publisher/source changes cannot retarget deletion.
  requestedRef: string;
  version: string;
  installedAt: number;
  targetDir: string;
};

export type NoxHubSkillUninstallPlanResult =
  | { ok: true; plan: NoxHubSkillUninstallPlan }
  | {
      ok: false;
      code: "missing" | "ambiguous" | "modified";
      error: string;
    };

export type SkillSourceOrigin = {
  version: 1;
  source: "path" | "git";
  spec: string;
  slug: string;
  installedAt: number;
  git?: {
    url: string;
    ref?: string;
    commit?: string;
    resolvedAt: string;
  };
};

export type CommittedSkillChange = {
  action: PluginHookSkillChangedEvent["action"];
  source: PluginHookSkillChangedEvent["source"];
  pluginId?: string;
  workspaceDir: string;
  before?: PluginHookSkillArtifact;
  after?: PluginHookSkillArtifact;
  logger?: { warn?: (message: string) => void };
};

export type WorkspaceSkillLifecycle = {
  installSkillDependencies: (params: {
    skillKey: string;
    spec: SkillInstallSpec;
    preferences: SkillsInstallPreferences;
    timeoutMs: number;
  }) => Promise<SkillInstallResult>;
  applyExtractedSkillRoot: (
    params: SkillRootInstallFiles & {
      changes?: {
        source: PluginHookSkillChangedEvent["source"];
        sourceVersion?: string;
      };
      beforeInstall?: (
        mode: "install" | "update",
      ) => Promise<{ error: string; failureKind: SkillArchiveInstallFailureKind } | undefined>;
    },
  ) => Promise<SkillRootApplyResult>;
  recordSkillSourceInstall: (params: {
    workspaceDir: string;
    targetDir: string;
    origin: SkillSourceOrigin;
  }) => Promise<void>;
  resolveNoxHubSkillVerificationTarget: (params: {
    workspaceDir: string;
    slug: string;
    version?: string;
    tag?: string;
    baseUrl?: string;
  }) => Promise<NoxHubSkillVerificationTargetResult>;
  preflightSkillOwnerState: (params: {
    workspaceDir: string;
    requested: NoxHubSkillRef;
    requestedLabel: string;
    version: string;
    integrity: string;
  }) => Promise<NoxHubSkillInstallPreflightResult>;
  resolveRequestedUpdateSlug: (params: {
    workspaceDir: string;
    requestedSlug: string;
    lock: NoxHubSkillsLockfile;
  }) => Promise<string>;
  resolveTrackedUpdateTarget: (params: {
    workspaceDir: string;
    slug: string;
    lock: NoxHubSkillsLockfile;
    baseUrl?: string;
  }) => Promise<TrackedUpdateTarget>;
  readNoxHubSkillsLockfile: (workspaceDir: string) => Promise<NoxHubSkillsLockfile>;
  recordNoxHubSkillInstall: (params: {
    workspaceDir: string;
    skillDir: string;
    origin: NoxHubSkillOrigin;
    verification?: NoxHubSkillVerificationLock;
    beforePersistentApply?: () => void;
  }) => Promise<void>;
  assertNoxHubSkillInstallState: (params: {
    workspaceDir: string;
    slug: string;
    force?: boolean;
  }) => Promise<void>;
  readInstalledNoxHubSkillFiles: (params: {
    skillDir: string;
  }) => Promise<{ fileTreeSha256: string; skillFile?: NoxHubSkillFileLock }>;
  planNoxHubSkillUninstall: (params: {
    workspaceDir: string;
    slug: string;
    expectedVersion: string;
  }) => Promise<NoxHubSkillUninstallPlanResult>;
  guardTrackedSkillLocalState: (params: {
    workspaceDir: string;
    slug: string;
    previousVersion: string | null;
  }) => Promise<
    { ok: true; plan: NoxHubSkillUninstallPlan | undefined } | { ok: false; error: string }
  >;
  applyNoxHubSkillUninstall: (
    plan: NoxHubSkillUninstallPlan,
    options: {
      beforePersistentApply?: () => void;
      beforeRollback?: () => void;
      onCommittedChange?: (params: CommittedSkillChange) => Promise<void>;
    },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
};

export type NoxHubSkillStatusLink =
  | (Omit<NoxHubSkillOrigin, "version"> & {
      status: "linked";
      valid: true;
      originPath: string;
      lockPath: string;
    })
  | {
      status: "invalid";
      valid: false;
      reason: string;
      registry?: string;
      slug?: string;
      installedVersion?: string;
      installedAt?: number;
      originPath?: string;
      lockPath?: string;
    };

export type LocalSkillCardStatus = {
  present: true;
  path: string;
  sizeBytes: number;
};
