import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  probePathCaseInsensitiveSync,
  resolvePathPrefixSync,
  retainEntryForPublication,
} from "@openclaw/fs-safe/advanced";
import { isPathInside } from "@openclaw/fs-safe/path";
import { resolveProfileStateDir } from "../cli/profile-utils.js";
import { inspectLegacyOAuthSidecarsBeforeConfigRecovery } from "../commands/doctor-auth-legacy-paths.js";
import type { NoxilConfigWithLegacyRoster } from "../config/legacy.roster.js";
import { resolveLegacyStateDirs, resolveNewStateDir, resolveStateDir } from "../config/paths.js";
import { inspectPersistedInstalledPluginIndexInstallRecordsSync } from "../plugins/installed-plugin-index-record-state.js";
import { clearPluginMetadataLifecycleCaches } from "../plugins/plugin-metadata-lifecycle.js";
import { withArtifactPreservingStateReads } from "../state/noxil-state-db-readonly.js";
import { resolveRequiredOsHomeDir, resolveUserPath } from "./home-dir.js";
import { resolveIdentityPathViaExistingAncestorSync } from "./path-existence.js";
import { resolveLegacyProfileMigrationExceptions } from "./state-migrations.profile-scope.js";

import { LEGACY_STATE_COPY_NOTICE_ID, openNoxilNotices } from "../noxil/notices/notices.js";
let autoMigrateStateDirChecked = false;

type StateDirMigrationResult = {
  migrated: boolean;
  skipped: boolean;
  changes: string[];
  warnings: string[];
  notices?: string[];
};

function lstatIfPresent(filePath: string): fs.Stats | null {
  try {
    return fs.lstatSync(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

function resolveProfileWorkspaceIdentity(workspace: string): string {
  try {
    // Config can own a workspace before it exists, including through dangling aliases.
    const resolved = resolvePathPrefixSync(workspace);
    const canonicalPath = path.join(resolved.existingPath, ...resolved.unresolvedSegments);
    if (
      resolved.unresolvedSegments.length > 0 &&
      probePathCaseInsensitiveSync(canonicalPath, { allowTemporaryProbe: false }) === true
    ) {
      return path.join(
        resolved.existingPath,
        ...resolved.unresolvedSegments.map((segment) =>
          segment.replace(/[A-Z]/g, (character) => character.toLowerCase()),
        ),
      );
    }
    return canonicalPath;
  } catch {
    return resolveIdentityPathViaExistingAncestorSync(workspace);
  }
}

function resolveConfiguredProfileWorkspace(params: {
  config?: NoxilConfigWithLegacyRoster;
  source: string;
  target: string;
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): string | undefined {
  const agents = params.config?.agents;
  const workspaces = [
    agents?.defaults?.workspace,
    ...Object.values(agents?.entries ?? {}).map((entry) => entry.workspace),
    ...(agents?.list ?? []).map((entry) => entry.workspace),
  ].flatMap((workspace) =>
    workspace?.trim()
      ? [resolveProfileWorkspaceIdentity(resolveUserPath(workspace, params.env, params.homedir))]
      : [],
  );
  if (workspaces.length === 0) {
    return undefined;
  }
  return [params.source, params.target].find((workspace) =>
    workspaces.includes(resolveProfileWorkspaceIdentity(workspace)),
  );
}

export function resolveLegacyProfileWorkspaceMigrationPaths(params: {
  config?: NoxilConfigWithLegacyRoster;
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): { source: string; target: string } | undefined {
  const env = params.env ?? process.env;
  const homedir = params.homedir ?? os.homedir;
  const { profileWorkspace: source } = resolveLegacyProfileMigrationExceptions({ env, homedir });
  if (!source) {
    return undefined;
  }
  const paths = {
    source,
    target: path.join(
      resolveProfileStateDir(env.NOXIL_PROFILE ?? "default", env, homedir),
      "workspace",
    ),
  };
  return resolveConfiguredProfileWorkspace({ ...params, ...paths }) ? undefined : paths;
}

export function resolvePendingLegacyProfileWorkspaceMigrationPaths(params: {
  config?: NoxilConfigWithLegacyRoster;
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): { source: string; target: string } | undefined {
  const paths = resolveLegacyProfileWorkspaceMigrationPaths(params);
  // An occupied target remains pending owner work: execution refuses it, so the
  // read-only plan must retain both endpoints instead of silently omitting it.
  return paths && lstatIfPresent(paths.source) ? paths : undefined;
}

export function migrateLegacyProfileWorkspace(params: {
  config?: NoxilConfigWithLegacyRoster;
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): { changes: string[]; warnings: string[]; notices?: string[] } {
  const paths = resolveLegacyProfileWorkspaceMigrationPaths({
    env: params.env,
    homedir: params.homedir,
  });
  if (!paths) {
    return { changes: [], warnings: [] };
  }

  try {
    const legacyDir = paths.source;
    const targetDir = paths.target;
    const legacyStat = lstatIfPresent(legacyDir);
    if (!legacyStat) {
      return { changes: [], warnings: [] };
    }
    const configured = resolveConfiguredProfileWorkspace({ ...params, ...paths });
    if (configured) {
      const other = configured === legacyDir ? targetDir : legacyDir;
      return {
        changes: [],
        warnings: [],
        ...(lstatIfPresent(other)
          ? {
              notices: [
                `Profile workspace: keeping configured workspace at ${configured}; existing workspace at ${other} was left unchanged.`,
              ],
            }
          : {}),
      };
    }
    if (!legacyStat.isDirectory() && !legacyStat.isSymbolicLink()) {
      return {
        changes: [],
        warnings: [
          `Profile workspace migration skipped: legacy path is not a directory (${legacyDir}).`,
        ],
      };
    }
    if (lstatIfPresent(targetDir)) {
      return {
        changes: [],
        warnings: [
          `Profile workspace migration skipped: target already exists (${targetDir}). Kept legacy workspace at ${legacyDir}; merge manually.`,
        ],
      };
    }
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.renameSync(legacyDir, targetDir);
    return { changes: [`Profile workspace: ${legacyDir} → ${targetDir}`], warnings: [] };
  } catch (error) {
    return {
      changes: [],
      warnings: [`Profile workspace migration failed: ${String(error)}`],
    };
  }
}

/** Default relocation names remain useful for locating retained pre-migration evidence. */
export function resolveLegacyStateDirMigrationCandidates(params: {
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): Array<{ source: string; target: string }> {
  const env = params.env ?? process.env;
  if (
    env.NOXIL_STATE_DIR?.trim() ||
    env.NOXIL_HOME?.trim() ||
    env.NOXIL_CONFIG_PATH?.trim()
  ) {
    return [];
  }
  const home = resolveRequiredOsHomeDir(env, params.homedir ?? os.homedir);
  const homedir = () => home;
  const target = resolveNewStateDir(homedir);
  return resolveLegacyStateDirs(homedir).map((source) => ({ source, target }));
}

export function resolvePendingLegacyStateDirMigrationPaths(params: {
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
}): { source: string; target: string } | undefined {
  return resolveLegacyStateDirMigrationCandidates(params).find(
    ({ source, target }) => lstatIfPresent(source) && !lstatIfPresent(target),
  );
}

export function resolveLegacyStateConfigPath(stateDir: string): string {
  const canonical = path.join(stateDir, "noxil.json");
  return fs.existsSync(canonical) ? canonical : path.join(stateDir, "noxil.json");
}

function renameLegacyPath(source: string, target: string, kind: "directory" | "file") {
  try {
    const parentPath = fs.realpathSync(path.dirname(source));
    const parent = { path: parentPath, identity: fs.statSync(parentPath, { bigint: true }) };
    const publication = retainEntryForPublication({
      source: {
        parent,
        basename: path.basename(source),
        expected: { ...fs.lstatSync(source, { bigint: true }), kind },
      },
      destination: { parent, basename: path.basename(target) },
      assertBeforeMutation: () => {},
    });
    const result = publication.publish();
    if (
      result.transition !== "committed" ||
      result.verification !== "verified" ||
      result.resources !== "closed" ||
      result.issues.length > 0
    ) {
      throw new AggregateError(
        result.issues.map((issue) => issue.cause),
        "Legacy rename did not complete cleanly.",
      );
    }
  } catch (cause) {
    throw new Error(
      `Could not complete legacy rename ${source} → ${target}; stop Noxil and inspect both paths before retrying Doctor.`,
      { cause },
    );
  }
}

export const LEGACY_STATE_COPY_NOTICE = "We copied your old OpenClaw data. The original is still there.";

/** Copy, never move: the legacy dir stays untouched. Publish via a sibling temp dir so a failure leaves no partial target. */
function copyLegacyStateDir(source: string, target: string) {
  const staging = `${target}.copying-${process.pid}`;
  try {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.cpSync(source, staging, {
      recursive: true,
      errorOnExist: true,
      force: false,
      verbatimSymlinks: true,
      preserveTimestamps: true,
    });
    renameLegacyPath(staging, target, "directory");
  } catch (cause) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw new Error(
      `Could not copy legacy state ${source} → ${target}; the original was not changed. Stop Noxil and inspect both paths before retrying Doctor.`,
      { cause },
    );
  }
}

type StateDirMigrationParams = {
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
};

/** Reserve the once-only migration while its caller transfers maintenance custody. */
export function prepareLegacyStateDirMigration(params: StateDirMigrationParams) {
  if (autoMigrateStateDirChecked) {
    return undefined;
  }
  const result = migrateLegacyStateDirRoot(params);
  autoMigrateStateDirChecked = true;
  return {
    stateDir: resolveStateDir(params.env ?? process.env, params.homedir ?? os.homedir),
    result,
  };
}

export async function autoMigrateLegacyStateDir(
  params: StateDirMigrationParams,
): Promise<StateDirMigrationResult> {
  const prepared = prepareLegacyStateDirMigration(params);
  return prepared ? prepared.result : { migrated: false, skipped: true, changes: [], warnings: [] };
}

function migrateLegacyStateDirRoot(params: StateDirMigrationParams): StateDirMigrationResult {
  const env = params.env ?? process.env;
  const paths = resolveLegacyStateDirMigrationCandidates(params).find(({ source }) =>
    lstatIfPresent(source),
  );
  const changes: string[] = [];
  const warnings: string[] = [];
  const notices: string[] = [];
  const result = () => ({
    migrated: changes.length > 0,
    skipped: !paths,
    changes,
    warnings,
    ...(notices.length > 0 ? { notices } : {}),
  });
  if (!paths) {
    return result();
  }
  const { source, target } = paths;
  if (lstatIfPresent(target)) {
    // The new state dir already exists: leave both untouched.
    return result();
  }
  if (!lstatIfPresent(source)?.isDirectory()) {
    warnings.push(
      `Legacy state path is not a directory: ${source}; move it manually before rerunning Doctor.`,
    );
    return result();
  }
  const configPath = resolveLegacyStateConfigPath(source);
  const sidecarPaths = inspectLegacyOAuthSidecarsBeforeConfigRecovery({
    env,
    configPath,
    stateDir: source,
  });
  const pluginInstallWarning = withArtifactPreservingStateReads(() =>
    inspectPersistedInstalledPluginIndexInstallRecordsSync({ stateDir: source }).status ===
    "invalid"
      ? `State dir migration skipped because persisted plugin install records in ${source} are invalid`
      : null,
  );
  if (pluginInstallWarning) {
    warnings.push(pluginInstallWarning);
    return result();
  }
  copyLegacyStateDir(source, target);
  clearPluginMetadataLifecycleCaches();
  changes.push(`State dir: copied ${source} → ${target} (original left in place)`);
  notices.push(LEGACY_STATE_COPY_NOTICE);
  try {
    openNoxilNotices(target).add(LEGACY_STATE_COPY_NOTICE_ID, LEGACY_STATE_COPY_NOTICE);
  } catch (error) {
    warnings.push(`Copied the old state but could not save the one-time notice: ${String(error)}`);
  }
  // Configured absolute/tilde locators are not rewritten by the directory owner.
  // Keep their preserved credential bytes recoverable without restoring a legacy alias.
  const movedOAuthDirs = new Set(
    sidecarPaths
      .filter((file) => isPathInside(source, file))
      .map((file) => path.dirname(path.dirname(file))),
  );
  for (const oauthDir of movedOAuthDirs) {
    const movedOAuthDir = path.join(target, path.relative(source, oauthDir));
    const quotedOAuthDir = `'${movedOAuthDir.replaceAll("'", "'\\''")}'`;
    warnings.push(
      `OAuth sidecars were preserved at ${movedOAuthDir} (previously ${oauthDir}). If an OAuth directory still points at the old location, update the configured NOXIL_OAUTH_DIR and run NOXIL_OAUTH_DIR=${quotedOAuthDir} noxil doctor --fix to recover those credentials.`,
    );
  }
  return result();
}

/** Read-only: whether {@link renameLegacyConfigFile} would rename `noxil.json`. */
export function hasPendingLegacyConfigFileRename(stateDir: string): boolean {
  return (
    Boolean(lstatIfPresent(path.join(stateDir, "noxil.json"))) &&
    !lstatIfPresent(path.join(stateDir, "noxil.json")) &&
    !lstatIfPresent(path.join(path.dirname(stateDir), ".noxil"))
  );
}

export function renameLegacyConfigFile(stateDir: string): string[] {
  const source = path.join(stateDir, "noxil.json");
  const target = path.join(stateDir, "noxil.json");
  if (!hasPendingLegacyConfigFileRename(stateDir)) {
    return [];
  }
  renameLegacyPath(source, target, "file");
  return [`Config: ${source} → ${target}`];
}
