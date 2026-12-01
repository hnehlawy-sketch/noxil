import path from "node:path";
import { normalizeModuleId } from "vite/module-runner";

// Exact source publications, not a naming convention. Keep symbol and string keys
// distinct; override stores and production singletons have separate lifecycle owners.
const publications: Record<string, string | symbol> = {
  "extensions/google/vertex-adc.ts": Symbol.for("noxil.google.vertexAdcTestApi"),
  "src/agents/agent-hooks/compaction-safeguard.ts": Symbol.for(
    "noxil.compactionSafeguardTestApi",
  ),
  "src/agents/auth-profiles/mutation-lineage.ts": Symbol.for(
    "noxil.runtimeAuthSnapshotsTestApi",
  ),
  "src/agents/auth-profiles/usage.ts": Symbol.for("noxil.authProfileUsageTestApi"),
  "src/agents/bash-process-registry.ts": Symbol.for("noxil.bashProcessRegistryTestApi"),
  "src/agents/mcp-ui-resource.ts": Symbol.for("noxil.mcpUiResourceTestApi"),
  "src/agents/prepared-model-runtime.ts": Symbol.for("noxil.preparedModelRuntimeTestApi"),
  "src/agents/session-suspension.ts": Symbol.for("noxil.sessionSuspensionTestApi"),
  "src/agents/subagents/registry/subagent-registry.ts": Symbol.for(
    "noxil.subagentRegistryTestApi",
  ),
  "src/agents/workspace-legacy-state.ts": Symbol.for("noxil.workspaceLegacyStateTestApi"),
  "src/agents/worktrees/run-lease.ts": Symbol.for("noxil.worktreeRunLeaseTestApi"),
  "src/auto-reply/usage-bar/template.ts": Symbol.for("noxil.usageBarTemplateTestApi"),
  "src/cli/gateway-cli/run.ts": Symbol.for("noxil.gatewayRunTestApi"),
  "src/commands/doctor-auth-migration-receipts.ts": Symbol.for(
    "noxil.authProfileMigrationReceiptsTestApi",
  ),
  "src/commands/doctor/shared/codex-native-assets.ts": Symbol.for(
    "noxil.codexNativeAssetsTestApi",
  ),
  "src/commands/doctor/shared/codex-route-session-repair.ts": Symbol.for(
    "noxil.codexRouteSessionRepairTestApi",
  ),
  "src/cron/service/active-run-cancellation.ts": Symbol.for("noxil.activeCronTaskRunTestApi"),
  "src/cron/session-reaper.ts": Symbol.for("noxil.cronSessionReaperTestApi"),
  "src/flows/doctor-health-contributions.ts": Symbol.for(
    "noxil.doctorHealthContributionsTestApi",
  ),
  "src/infra/exec-approvals-sqlite.ts": Symbol.for("noxil.execApprovalsStoreTestApi"),
  "src/logging/diagnostic-run-activity.ts": Symbol.for("noxil.diagnosticRunActivityTestApi"),
  "src/logging/secret-redaction-registry.ts": Symbol.for("noxil.secretRedactionRegistryTestApi"),
  "src/node-host/plugin-node-host.ts": Symbol.for("noxil.nodeHostPluginTestApi"),
  "src/plugins/memory-runtime.ts": Symbol.for("noxil.memoryRuntimeTestApi"),
  "src/sessions/session-controller.stop.ts": Symbol.for("noxil.sessionControllerTestApi"),
  "src/sessions/session-controller.storage.ts": Symbol.for("noxil.sessionControllerTestApi"),
  "src/sessions/session-upstream-monitor.ts": Symbol.for("noxil.sessionUpstreamMonitorTestApi"),
  "src/skills/runtime/remote-skills.ts": Symbol.for("noxil.remoteNodeSkillsTestApi"),
  "src/talk/client-voice-session.ts": Symbol.for("noxil.clientVoiceSessionTestApi"),
};

// Vite's EvaluatedModuleNode.file is a normalized, query-free filesystem path.
// Store only paths and keys: this table must never retain published API values.
export const repositoryTestApiPublications: ReadonlyMap<string, string | symbol> = new Map(
  Object.entries(publications).map(([source, key]) => [
    normalizeModuleId(path.resolve(import.meta.dirname, "..", source)),
    key,
  ]),
);
