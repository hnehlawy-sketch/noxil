import {
  isSensitiveUrlConfigPath,
  SENSITIVE_URL_HINT_TAG,
} from "@noxil/net-policy/redact-sensitive-url";
import type { z } from "zod";
import type { ConfigUiHints } from "../shared/config-ui-hints-types.js";
import { isPluginOwnedChannelConfigPath } from "./channel-config-keys.js";
import { FIELD_HELP } from "./schema.help.js";
import { INHERITED_DEFAULT_PLACEHOLDERS } from "./schema.inherited-defaults.js";
import { FIELD_LABELS } from "./schema.labels.js";
import { applyConfigTierHints } from "./schema.tiers.js";
import { walkConfigSchema } from "./schema.walk.js";
import { isSensitiveConfigPath } from "./sensitive-paths.js";
import { sensitive } from "./zod-schema.sensitive.js";

export type { ConfigUiHint, ConfigUiHints } from "../shared/config-ui-hints-types.js";

const GROUP_HINTS = [
  ["wizard", "Wizard", 20],
  ["update", "Update", 25],
  ["cli", "CLI", 26],
  ["diagnostics", "Diagnostics", 27],
  ["telemetry", "Telemetry", 28],
  ["logging", "Logging", 900],
  ["gateway", "Gateway", 30],
  ["nodeHost", "Node Host", 35],
  ["cloudWorkers", "Cloud Workers", 37],
  ["desktop", "Desktop", 38],
  ["database", "Database (Experimental)", 39],
  ["storage", "Storage", 39],
  ["agents", "Agents", 40],
  ["tools", "Tools", 50],
  ["bindings", "Bindings", 55],
  ["audio", "Audio", 60],
  ["models", "Models", 70],
  ["messages", "Messages", 80],
  ["commands", "Commands", 85],
  ["session", "Session", 90],
  ["cron", "Automations", 100],
  ["worktreeRoot", "Worktree Root", 105],
  ["worktreeAcceleration", "Worktree Acceleration", 106],
  ["worktreeMaxCount", "Maximum Managed Worktrees", 107],
  ["repositoryBranchPrefix", "Repository Branch Prefix", 108],
  ["hooks", "Hooks", 110],
  ["ui", "UI", 120],
  ["browser", "Browser", 130],
  ["talk", "Talk", 140],
  ["channels", "Messaging Channels", 150],
  ["skills", "Skills", 200],
  ["plugins", "Plugins", 205],
  ["discovery", "Discovery", 210],
  ["presence", "Presence", 220],
  ["voicewake", "Voice Wake", 230],
] as const;

// docsUrl targets task-oriented or beginner pages; configuration-reference anchors are banned.
const SECTION_DOCS_URLS = {
  accessGroups: "https://docs.noxil.invalid/channels/access-groups",
  messages: "https://docs.noxil.invalid/concepts/messages",
  tts: "https://docs.noxil.invalid/tools/tts",
  commands: "https://docs.noxil.invalid/tools/slash-commands",
  hooks: "https://docs.noxil.invalid/automation/hooks",
  cron: "https://docs.noxil.invalid/automation/cron-jobs",
  bindings: "https://docs.noxil.invalid/concepts/agent-bindings",
  plugins: "https://docs.noxil.invalid/plugins/manage-plugins",
  mcp: "https://docs.noxil.invalid/tools/mcp",
  memory: "https://docs.noxil.invalid/concepts/memory",
  talk: "https://docs.noxil.invalid/nodes/talk",
  gateway: "https://docs.noxil.invalid/gateway/configuration",
  browser: "https://docs.noxil.invalid/tools/browser",
  nodeHost: "https://docs.noxil.invalid/nodes",
  discovery: "https://docs.noxil.invalid/gateway/discovery",
  acp: "https://docs.noxil.invalid/tools/acp-agents",
  agents: "https://docs.noxil.invalid/concepts/agent",
  models: "https://docs.noxil.invalid/concepts/models",
  skills: "https://docs.noxil.invalid/tools/skills",
  tools: "https://docs.noxil.invalid/tools",
  session: "https://docs.noxil.invalid/concepts/session",
  security: "https://docs.noxil.invalid/gateway/security",
  approvals: "https://docs.noxil.invalid/tools/exec-approvals",
  env: "https://docs.noxil.invalid/help/environment",
  auth: "https://docs.noxil.invalid/concepts/oauth",
  update: "https://docs.noxil.invalid/install/updating",
  telemetry: "https://docs.noxil.invalid/gateway/telemetry",
  logging: "https://docs.noxil.invalid/logging",
  diagnostics: "https://docs.noxil.invalid/gateway/diagnostics",
  cli: "https://docs.noxil.invalid/cli",
  secrets: "https://docs.noxil.invalid/gateway/secrets",
  ui: "https://docs.noxil.invalid/web/control-ui",
  wizard: "https://docs.noxil.invalid/start/wizard",
  channels: "https://docs.noxil.invalid/channels",
  broadcast: "https://docs.noxil.invalid/channels/broadcast-groups",
  audio: "https://docs.noxil.invalid/nodes/audio",
  voicewake: "https://docs.noxil.invalid/nodes/voicewake",
  presence: "https://docs.noxil.invalid/concepts/presence",
  cloudWorkers: "https://docs.noxil.invalid/gateway/cloud-workers",
  database: "https://docs.noxil.invalid/reference/database-engines",
  storage: "https://docs.noxil.invalid/concepts/storage-locations",
  desktop: "https://docs.noxil.invalid/gateway/configuration",
  repositoryBranchPrefix: "https://docs.noxil.invalid/gateway/config-runtime#repositorybranchprefix",
  worktreeRoot: "https://docs.noxil.invalid/concepts/managed-worktrees",
  worktreeAcceleration: "https://docs.noxil.invalid/concepts/managed-worktrees",
  worktreeMaxCount: "https://docs.noxil.invalid/concepts/managed-worktrees",
  proxy: "https://docs.noxil.invalid/security/network-proxy",
  transcripts: "https://docs.noxil.invalid/plugins/meeting-plugins",
  surfaces: "https://docs.noxil.invalid/concepts/messages",
} as const satisfies Record<string, string>;

const FIELD_PLACEHOLDERS: Record<string, string> = {
  "plugins.entries.*.hooks.timeoutMs": "Automatic (per hook)",
  "plugins.entries.*.hooks.timeouts.*": "Automatic (plugin or hook default)",
  "gateway.cliAgents.enabled": "Default (enabled)",
  "nodeHost.autoUpdate.enabled": "Default (enabled)",
  "tools.loopDetection.enabled": "Default (on)",
  "gateway.publicOrigin": "https://gateway.example.com",
  "gateway.remote.url": "ws://host:18789",
  "gateway.remote.tlsFingerprint": "sha256:ab12cd34…",
  "gateway.remote.sshTarget": "user@host",
  "gateway.remote.sshHostKeyPolicy": "strict",
  "gateway.controlUi.basePath": "/noxil",
  "gateway.controlUi.environment.label": "edge",
  "gateway.controlUi.root": "dist/control-ui",
  "gateway.controlUi.allowedOrigins": "https://control.example.com",
  "gateway.push.apns.relay.baseUrl": "https://ios-push-relay.noxil.invalid",
  "agents.entries.*.identity.avatar": "avatars/noxil.png",
};

/** Build core config UI hints while leaving plugin-owned channel hints to plugin schemas. */
export function buildBaseHints(): ConfigUiHints {
  const hints: ConfigUiHints = {};
  for (const [group, label, order] of GROUP_HINTS) {
    hints[group] = {
      label,
      group: label,
      order,
    };
  }
  for (const [path, docsUrl] of Object.entries(SECTION_DOCS_URLS)) {
    hints[path] = { ...hints[path], docsUrl };
  }
  for (const [metadata, field] of [
    [FIELD_LABELS, "label"],
    [FIELD_HELP, "help"],
    [FIELD_PLACEHOLDERS, "placeholder"],
    [INHERITED_DEFAULT_PLACEHOLDERS, "placeholder"],
  ] as const) {
    for (const [path, value] of Object.entries(metadata)) {
      if (!isPluginOwnedChannelConfigPath(path)) {
        hints[path] = { ...hints[path], [field]: value };
      }
    }
  }
  for (const path of Object.keys(INHERITED_DEFAULT_PLACEHOLDERS)) {
    if (hints[path]) {
      hints[path] = { ...hints[path], inheritedDefault: true };
    }
  }

  for (const path of ["agents.defaults.models.*", "agents.entries.*.models.*"]) {
    const runtimePath = `${path}.agentRuntime`;
    const codeModePath = `${path}.codeMode`;
    hints[runtimePath] = { ...hints[runtimePath], order: -2 };
    hints[codeModePath] = { ...hints[codeModePath], order: -1, placeholder: "Default" };
  }
  return applyConfigTierHints(hints);
}

/** Mark sensitive config paths in a hint map without overwriting explicit sensitivity metadata. */
export function applySensitiveHints(
  hints: ConfigUiHints,
  allowedKeys?: ReadonlySet<string>,
): ConfigUiHints {
  const next = { ...hints };
  const keys = allowedKeys ? [...allowedKeys] : Object.keys(next);
  for (const key of keys) {
    const current = next[key];
    if (current?.sensitive !== undefined) {
      continue;
    }
    if (isSensitiveConfigPath(key)) {
      next[key] = { ...current, sensitive: true };
    }
  }
  return next;
}

/** Add the sensitive-url tag to hint paths that carry URLs with credential risk. */
export function applySensitiveUrlHints(
  hints: ConfigUiHints,
  allowedKeys?: ReadonlySet<string>,
): ConfigUiHints {
  const next = { ...hints };
  const keys = allowedKeys ? [...allowedKeys] : Object.keys(next);
  for (const key of keys) {
    if (!isSensitiveUrlConfigPath(key)) {
      continue;
    }
    const current = next[key];
    const tags = new Set(current?.tags ?? []);
    tags.add(SENSITIVE_URL_HINT_TAG);
    next[key] = {
      ...current,
      tags: [...tags],
    };
  }
  return next;
}

/**
 * Traverses the Zod schema tree and returns a copy of `hints` with every
 * sensitive path marked and credential-bearing URL paths tagged.
 */
export function mapSensitivePaths(
  schema: z.ZodType,
  path: string,
  hints: ConfigUiHints,
): ConfigUiHints {
  const next = { ...hints };
  const urlPaths = new Set<string>();
  walkConfigSchema(schema, path, (fieldSchema, fieldPath) => {
    if (sensitive.has(fieldSchema)) {
      next[fieldPath] = { ...next[fieldPath], sensitive: true };
    }
    if (fieldPath && isSensitiveUrlConfigPath(fieldPath)) {
      urlPaths.add(fieldPath);
    }
  });
  return applySensitiveUrlHints(next, urlPaths);
}
