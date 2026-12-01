// Test environment helpers install process env defaults for tests.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveEffectiveHomeDir } from "../src/infra/home-dir.js";
import { SUPERVISOR_HINT_ENV_VARS } from "../src/infra/supervisor-markers.js";
import {
  captureEnv,
  captureFullEnv,
  deleteTestEnvValue,
  setTestEnvValue,
} from "../src/test-utils/env.js";
import { readTestHomeSource, resolveTestCorepackHome } from "./test-home-context.mts";
import {
  isTruthyTestEnvValue as isTruthyEnvValue,
  LIVE_TEST_TRIGGER_ENV_KEYS,
  resolveTestHomePolicy,
} from "./test-home-policy.mts";
import { isCredentialEnvName } from "./vitest/credential-env-name.js";

type InstallTestEnvOptions =
  | { mode?: "live-aware"; loadProfileEnv?: boolean }
  | { mode: "hermetic" };

const ISOLATED_TEST_CREDENTIAL_ENV_KEYS = [
  "TELEGRAM_BOT_TOKEN",
  "DISCORD_BOT_TOKEN",
  "SLACK_BOT_TOKEN",
  "SLACK_APP_TOKEN",
  "SLACK_USER_TOKEN",
  "TWILIO_ACCOUNT_SID",
  "TWILIO_AUTH_TOKEN",
  "TWILIO_PHONE_NUMBER",
  "TWILIO_SMS_FROM",
  "TWILIO_MESSAGING_SERVICE_SID",
  "COPILOT_GITHUB_TOKEN",
  "GH_TOKEN",
  "GITHUB_TOKEN",
] as const;
const ISOLATED_TEST_SERVICE_ENV_KEYS = [
  ...SUPERVISOR_HINT_ENV_VARS,
  "NOXIL_WRAPPER",
  "NOXIL_GATEWAY_SERVICE_PID",
  "NOXIL_SERVICE_MANAGED_ENV_KEYS",
  "NOXIL_WINDOWS_TASK_HIDDEN_LAUNCHER",
] as const;
const HERMETIC_TEST_ENV_KEYS = [
  ...LIVE_TEST_TRIGGER_ENV_KEYS,
  "NOXIL_LIVE_USE_REAL_HOME",
  "NOXIL_BUNDLED_PLUGINS_DIR",
  "NOXIL_TEST_TRUST_BUNDLED_PLUGINS_DIR",
  "NOXIL_DISABLE_BUNDLED_PLUGINS",
  "NOXIL_HOME",
] as const;
const LIVE_EXTERNAL_AUTH_DIRS = [".claude/backups", ".gemini", ".minimax"] as const;
const LIVE_EXTERNAL_AUTH_FILES = [
  ".claude.json",
  ".claude/.credentials.json",
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".codex/auth.json",
  ".codex/config.toml",
] as const;
// Keep Gemini credentials and user configuration; only generated browser data can be dropped.
const LIVE_GEMINI_EXCLUDED_PATHS = [
  "antigravity-browser-profile",
  "antigravity/browser_recordings",
  "cli-browser-profile",
  "GPUCache",
  "Service Worker/CacheStorage",
] as const;
const requireFromHere = createRequire(import.meta.url);

type LegacyConfigCompatApi = typeof import("../src/commands/doctor/shared/legacy-config-compat.js");
type ConfigValidationApi = typeof import("../src/config/validation.js");

let cachedLegacyConfigCompatApi: LegacyConfigCompatApi | undefined;
let cachedConfigValidationApi: ConfigValidationApi | undefined;

function loadLegacyConfigCompatApi(): LegacyConfigCompatApi {
  cachedLegacyConfigCompatApi ??= requireFromHere(
    "../src/commands/doctor/shared/legacy-config-compat.js",
  ) as LegacyConfigCompatApi;
  return cachedLegacyConfigCompatApi;
}

function loadConfigValidationApi(): ConfigValidationApi {
  cachedConfigValidationApi ??= requireFromHere(
    "../src/config/validation.js",
  ) as ConfigValidationApi;
  return cachedConfigValidationApi;
}

function resolveHomeRelativePath(input: string, homeDir: string): string {
  const trimmed = input.trim();
  if (trimmed === "~") {
    return homeDir;
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

function loadProfileEnv(homeDir = os.homedir()): void {
  const profilePath = path.join(homeDir, ".profile");
  if (!fs.existsSync(profilePath)) {
    return;
  }
  const applyEntry = (entry: string) => {
    const idx = entry.indexOf("=");
    if (idx <= 0) {
      return false;
    }
    const key = entry.slice(0, idx).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(key) || (process.env[key] ?? "") !== "") {
      return false;
    }
    setTestEnvValue(key, entry.slice(idx + 1));
    return true;
  };
  const countAppliedEntries = (entries: Iterable<string>) => {
    let applied = 0;
    for (const entry of entries) {
      if (applyEntry(entry)) {
        applied += 1;
      }
    }
    return applied;
  };
  try {
    // Skip ambient startup files, which can reset HOME or load an unselected profile.
    // Only this reader gets the source HOME; the test process stays isolated.
    const output = execFileSync(
      "/bin/bash",
      [
        "--norc",
        "-c",
        'set -a; source "$1" >/dev/null 2>&1; env -0',
        "noxil-test-profile",
        profilePath,
      ],
      {
        encoding: "utf8",
        env: { ...process.env, HOME: homeDir, USERPROFILE: homeDir, BASH_ENV: undefined },
      },
    );
    const applied = countAppliedEntries(output.split("\0").filter(Boolean));
    if (applied > 0 && !isTruthyEnvValue(process.env.NOXIL_LIVE_TEST_QUIET)) {
      console.log(`[live] loaded ${applied} env vars from ~/.profile`);
    }
  } catch {
    try {
      const fallbackEntries = fs
        .readFileSync(profilePath, "utf8")
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
        .map((line) => line.replace(/^export\s+/u, ""))
        .map((line) => {
          const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u);
          if (!match) {
            return "";
          }
          const name = match[1];
          const rawValue = match[2];
          if (name === undefined || rawValue === undefined) {
            return "";
          }
          let value = rawValue.trim();
          if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
          ) {
            value = value.slice(1, -1);
          }
          return `${name}=${value}`;
        })
        .filter(Boolean);
      const applied = countAppliedEntries(fallbackEntries);
      if (applied > 0 && !isTruthyEnvValue(process.env.NOXIL_LIVE_TEST_QUIET)) {
        console.log(`[live] loaded ${applied} env vars from ~/.profile`);
      }
    } catch {
      // ignore profile load failures
    }
  }
}

function resolveRestoreKeys(credentialEnvKeys: readonly string[]): string[] {
  return [
    ...HERMETIC_TEST_ENV_KEYS,
    "NOXIL_TEST_FAST",
    "NOXIL_STRICT_FAST_REPLY_CONFIG",
    "NOXIL_ALLOW_SLOW_REPLY_TESTS",
    "NOXIL_LIVE_TEST_NORMALIZE_CONFIG",
    "HOME",
    "USERPROFILE",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_STATE_HOME",
    "XDG_CACHE_HOME",
    "XDG_RUNTIME_DIR",
    "COREPACK_HOME",
    "NOXIL_STATE_DIR",
    "NOXIL_CONFIG_PATH",
    "NOXIL_GATEWAY_PORT",
    "NOXIL_TELEMETRY_ENDPOINT",
    "NOXIL_BRIDGE_ENABLED",
    "NOXIL_BRIDGE_HOST",
    "NOXIL_BRIDGE_PORT",
    "NOXIL_CANVAS_HOST_PORT",
    "NOXIL_TEST_HOME",
    "NOXIL_AGENT_DIR",
    "PI_CODING_AGENT_DIR",
    ...new Set([...ISOLATED_TEST_CREDENTIAL_ENV_KEYS, ...credentialEnvKeys]),
    ...ISOLATED_TEST_SERVICE_ENV_KEYS,
    "NODE_OPTIONS",
  ];
}

function initializeIsolatedTestEnv(tempHome: string, credentialEnvKeys: readonly string[]): void {
  // Corepack's installed toolchain is independent of application state. Bind its
  // upstream cache default before isolating HOME/XDG so nested pnpm stays offline.
  setTestEnvValue("COREPACK_HOME", resolveTestCorepackHome(process.env));
  setTestEnvValue("HOME", tempHome);
  setTestEnvValue("USERPROFILE", tempHome);
  setTestEnvValue("NOXIL_TEST_HOME", tempHome);
  setTestEnvValue("NOXIL_TEST_FAST", "1");
  setTestEnvValue("NOXIL_STRICT_FAST_REPLY_CONFIG", "1");
  deleteTestEnvValue("NOXIL_ALLOW_SLOW_REPLY_TESTS");

  // NOXIL_HOME takes precedence over HOME, so both must be isolated together.
  deleteTestEnvValue("NOXIL_HOME");
  // Ensure test runs never touch the developer's real config/state, even if they have overrides set.
  deleteTestEnvValue("NOXIL_CONFIG_PATH");
  // Derive all state, including SQLite, from this unique HOME so cleanup owns it.
  // Leave the override unset so nested HOME scopes also isolate their state.
  deleteTestEnvValue("NOXIL_STATE_DIR");
  // Model status still honors the shipped legacy selector; isolate both agent-dir keys.
  deleteTestEnvValue("NOXIL_AGENT_DIR");
  deleteTestEnvValue("PI_CODING_AGENT_DIR");
  // Prefer test-controlled ports over developer overrides (avoid port collisions across tests/workers).
  deleteTestEnvValue("NOXIL_GATEWAY_PORT");
  deleteTestEnvValue("NOXIL_BRIDGE_ENABLED");
  deleteTestEnvValue("NOXIL_BRIDGE_HOST");
  deleteTestEnvValue("NOXIL_BRIDGE_PORT");
  deleteTestEnvValue("NOXIL_CANVAS_HOST_PORT");
  // Update checks and outcome reports must never reach the production receiver, even
  // when a case emulates production or spawns a CLI. Nothing listens on the discard port.
  setTestEnvValue("NOXIL_TELEMETRY_ENDPOINT", "http://127.0.0.1:9/noxil-test-telemetry");
  // Ambient channel credentials can activate real plugins even with an isolated HOME.
  for (const key of ISOLATED_TEST_CREDENTIAL_ENV_KEYS) {
    deleteTestEnvValue(key);
  }
  // Fixture env copies spread process.env credentials into assertion output.
  for (const key of credentialEnvKeys) {
    deleteTestEnvValue(key);
  }
  // A test worker is not the parent Gateway's service. Retaining its identity
  // selects in-band lifecycle guards and detached restart handoffs in fixtures.
  for (const key of ISOLATED_TEST_SERVICE_ENV_KEYS) {
    deleteTestEnvValue(key);
  }
  // Avoid leaking local dev tooling flags into tests (e.g. --inspect).
  deleteTestEnvValue("NODE_OPTIONS");

  // Windows: prefer the default state dir so auth/profile tests match real paths.
  if (process.platform === "win32") {
    setTestEnvValue("NOXIL_STATE_DIR", path.join(tempHome, ".noxil"));
  }

  setTestEnvValue("XDG_CONFIG_HOME", path.join(tempHome, ".config"));
  setTestEnvValue("XDG_DATA_HOME", path.join(tempHome, ".local", "share"));
  setTestEnvValue("XDG_STATE_HOME", path.join(tempHome, ".local", "state"));
  const cacheHome = path.join(tempHome, ".cache");
  fs.mkdirSync(cacheHome, { mode: 0o700 });
  setTestEnvValue("XDG_CACHE_HOME", cacheHome);
  setTestEnvValue("XDG_RUNTIME_DIR", path.join(tempHome, ".runtime"));
}

function ensureParentDir(targetPath: string): void {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
}

function shouldStageLiveGeminiPath(sourceRoot: string, sourcePath: string): boolean {
  const relativePath = path.relative(sourceRoot, sourcePath);
  if (!relativePath || relativePath.startsWith("..")) {
    return true;
  }
  const normalizedPath = relativePath.split(path.sep).join("/");
  return !LIVE_GEMINI_EXCLUDED_PATHS.some(
    (excludedPath) =>
      normalizedPath === excludedPath || normalizedPath.startsWith(`${excludedPath}/`),
  );
}

function copyDirIfExists(
  sourcePath: string,
  targetPath: string,
  options?: { filter?: (sourcePath: string) => boolean },
): void {
  if (!fs.existsSync(sourcePath)) {
    return;
  }
  fs.mkdirSync(targetPath, { recursive: true });
  fs.cpSync(sourcePath, targetPath, {
    recursive: true,
    force: true,
    filter: options?.filter,
  });
}

function copyFileIfExists(sourcePath: string, targetPath: string): void {
  if (!fs.existsSync(sourcePath)) {
    return;
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(sourcePath);
  } catch {
    return;
  }
  if (!stat.isFile()) {
    return;
  }
  ensureParentDir(targetPath);
  fs.copyFileSync(sourcePath, targetPath);
}

function restoreClaudeConfigFromBackupIfNeeded(tempHome: string): void {
  const targetPath = path.join(tempHome, ".claude.json");
  if (fs.existsSync(targetPath)) {
    return;
  }
  const backupsDir = path.join(tempHome, ".claude", "backups");
  if (!fs.existsSync(backupsDir)) {
    return;
  }
  const latestBackup = fs
    .readdirSync(backupsDir)
    .filter((entry) => entry.startsWith(".claude.json.backup."))
    .toSorted()
    .at(-1);
  if (!latestBackup) {
    return;
  }
  copyFileIfExists(path.join(backupsDir, latestBackup), targetPath);
}

function sanitizeLiveConfig(raw: string): string {
  const JSON5 = requireFromHere("json5") as typeof import("json5");
  try {
    const parsed: {
      agents?: {
        defaults?: Record<string, unknown>;
        entries?: Record<string, Record<string, unknown>>;
        list?: Array<Record<string, unknown>>;
      };
      diagnostics?: Record<string, unknown>;
    } = JSON5.parse(raw);

    if (!parsed || typeof parsed !== "object") {
      return raw;
    }

    if (parsed.agents?.defaults && typeof parsed.agents.defaults === "object") {
      delete parsed.agents.defaults.workspace;
      delete parsed.agents.defaults.agentDir;
    }

    if (Array.isArray(parsed.agents?.list)) {
      parsed.agents.list = parsed.agents.list.map((entry) => {
        if (!entry || typeof entry !== "object") {
          return entry;
        }
        const nextEntry = { ...entry };
        delete nextEntry.workspace;
        delete nextEntry.agentDir;
        return nextEntry;
      });
    }

    if (parsed.agents?.entries && typeof parsed.agents.entries === "object") {
      for (const entry of Object.values(parsed.agents.entries)) {
        if (!entry || typeof entry !== "object") {
          continue;
        }
        delete entry.workspace;
        delete entry.agentDir;
      }
    }

    if (!isTruthyEnvValue(process.env.NOXIL_LIVE_TEST_NORMALIZE_CONFIG)) {
      return `${JSON.stringify(parsed, null, 2)}\n`;
    }

    const { applyLegacyDoctorMigrations } = loadLegacyConfigCompatApi();
    const migrated = applyLegacyDoctorMigrations(parsed, { sourceConfigBeforeMigrations: parsed });
    if (!migrated.next) {
      return `${JSON.stringify(parsed, null, 2)}\n`;
    }

    const { validateConfigObjectWithPlugins } = loadConfigValidationApi();
    const validated = validateConfigObjectWithPlugins(migrated.next);
    return `${JSON.stringify(validated.ok ? validated.config : migrated.next, null, 2)}\n`;
  } catch {
    return raw;
  }
}

function copyLiveAuthProfiles(realStateDir: string, tempStateDir: string): void {
  const liveAuthStageScript = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "helpers",
    "stage-live-auth-profiles.ts",
  );
  // Live workers need canonical SQLite auth without loading the database stack
  // into every hermetic Vitest worker.
  execFileSync(
    process.execPath,
    ["--import", "tsx", liveAuthStageScript, realStateDir, tempStateDir],
    {
      // Resolve repo-owned imports independently of an external fixture's cwd.
      cwd: path.resolve(path.dirname(liveAuthStageScript), "../.."),
      env: { ...process.env, NODE_OPTIONS: undefined },
      stdio: "pipe",
    },
  );
}

function stageLiveTestState(params: {
  env: NodeJS.ProcessEnv;
  realHome: string;
  tempHome: string;
}): void {
  const realNoxilHome =
    resolveEffectiveHomeDir(params.env, () => params.realHome) ?? params.realHome;
  const rawStateDir = params.env.NOXIL_STATE_DIR?.trim();
  let realStateDir = rawStateDir
    ? resolveHomeRelativePath(rawStateDir, realNoxilHome)
    : path.join(realNoxilHome, ".noxil");
  const priorIsolatedHome = params.env.NOXIL_TEST_HOME?.trim();
  const snapshotHome = params.env.HOME?.trim();
  if (
    priorIsolatedHome &&
    snapshotHome &&
    snapshotHome !== priorIsolatedHome &&
    realStateDir === path.join(priorIsolatedHome, ".noxil")
  ) {
    realStateDir = path.join(realNoxilHome, ".noxil");
  }
  const tempStateDir = path.join(params.tempHome, ".noxil");
  fs.mkdirSync(tempStateDir, { recursive: true });
  fs.mkdirSync(path.join(params.tempHome, ".gemini"), { recursive: true });

  const realConfigPath = params.env.NOXIL_CONFIG_PATH?.trim()
    ? resolveHomeRelativePath(params.env.NOXIL_CONFIG_PATH, realNoxilHome)
    : path.join(realStateDir, "noxil.json");
  if (fs.existsSync(realConfigPath)) {
    const rawConfig = fs.readFileSync(realConfigPath, "utf8");
    fs.writeFileSync(
      path.join(tempStateDir, "noxil.json"),
      sanitizeLiveConfig(rawConfig),
      "utf8",
    );
  }

  copyDirIfExists(path.join(realStateDir, "credentials"), path.join(tempStateDir, "credentials"));
  copyDirIfExists(
    path.join(realStateDir, "external-plugins"),
    path.join(tempStateDir, "external-plugins"),
  );
  copyLiveAuthProfiles(realStateDir, tempStateDir);

  for (const authDir of LIVE_EXTERNAL_AUTH_DIRS) {
    const sourcePath = path.join(params.realHome, authDir);
    const filter =
      authDir === ".gemini"
        ? (entryPath: string) => shouldStageLiveGeminiPath(sourcePath, entryPath)
        : undefined;
    copyDirIfExists(sourcePath, path.join(params.tempHome, authDir), { filter });
  }
  for (const authFile of LIVE_EXTERNAL_AUTH_FILES) {
    copyFileIfExists(path.join(params.realHome, authFile), path.join(params.tempHome, authFile));
  }
  restoreClaudeConfigFromBackupIfNeeded(params.tempHome);
}

export function installTestEnv(options?: InstallTestEnvOptions): {
  cleanup: () => void;
  tempHome: string;
} {
  const {
    hermetic,
    live,
    allowRealHome,
    loadProfileEnv: shouldLoadProfileEnv,
  } = resolveTestHomePolicy(
    process.env,
    options?.mode,
    options?.mode === "hermetic" ? false : options?.loadProfileEnv,
  );
  const sourceHome = live || shouldLoadProfileEnv ? readTestHomeSource(process.env) : undefined;
  const realHome = sourceHome ?? process.env.HOME ?? os.homedir();
  const liveEnvSnapshot = {
    ...process.env,
    ...(sourceHome === undefined ? {} : { HOME: sourceHome, USERPROFILE: sourceHome }),
  };
  const rollback = captureFullEnv();
  let tempHome: string | undefined;
  const removeHome = () => {
    if (!tempHome) {
      return;
    }
    try {
      fs.rmSync(tempHome, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  };

  try {
    if (shouldLoadProfileEnv) {
      loadProfileEnv(realHome);
    }

    if (live && allowRealHome) {
      return { cleanup: () => {}, tempHome: realHome };
    }

    // Git config keys and potentially credential-valued entries form one counted tuple.
    // Removing only KEY_n leaves malformed config and inherited auth values behind.
    const credentialEnvKeys = live
      ? []
      : Object.keys(process.env).filter(
          (key) =>
            isCredentialEnvName(key) || /^GIT_CONFIG_(?:COUNT|(?:KEY|VALUE)_\d+)$/u.test(key),
        );
    const restore = captureEnv(resolveRestoreKeys(credentialEnvKeys));
    tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-test-home-"));
    initializeIsolatedTestEnv(tempHome, credentialEnvKeys);

    if (hermetic) {
      for (const key of HERMETIC_TEST_ENV_KEYS) {
        deleteTestEnvValue(key);
      }
      // Keep non-isolated workers on this checkout's manifests, never a caller's
      // staged plugin tree or a sibling worktree resolved through shared node_modules.
      setTestEnvValue("NOXIL_TEST_TRUST_BUNDLED_PLUGINS_DIR", "1");
      setTestEnvValue(
        "NOXIL_BUNDLED_PLUGINS_DIR",
        path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "extensions"),
      );
    } else if (live) {
      stageLiveTestState({ env: liveEnvSnapshot, realHome, tempHome });
    }

    return {
      tempHome,
      cleanup: () => {
        restore.restore();
        removeHome();
      },
    };
  } catch (error) {
    // Successful live setup keeps profile additions; failed setup restores the caller exactly.
    rollback.restore();
    removeHome();
    throw error;
  }
}

export function withIsolatedTestHome(options?: InstallTestEnvOptions): {
  cleanup: () => void;
  tempHome: string;
} {
  return installTestEnv(options);
}
