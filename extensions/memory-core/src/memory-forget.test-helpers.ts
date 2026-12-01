import path from "node:path";
import {
  resolveSessionTranscriptsDirForAgent,
  type NoxilConfig,
} from "noxil/plugin-sdk/memory-core-host-engine-foundation";
import { resetPluginStateStoreForTests } from "noxil/plugin-sdk/plugin-state-test-runtime";
import { setRuntimeConfigSnapshot } from "noxil/plugin-sdk/runtime-config-snapshot";
import { patchSessionEntry } from "noxil/plugin-sdk/session-store-runtime";
import { openNoxilAgentDatabase } from "noxil/plugin-sdk/sqlite-runtime";
import { createNoxilTestState } from "noxil/plugin-sdk/test-state";
import { configureMemoryCoreDreamingStateForTests } from "./test-helpers.js";

export async function createMemoryForgetFixture(prefix = "noxil-memory-forget-") {
  const state = await createNoxilTestState({ prefix, layout: "state-only" });
  const { stateDir, workspaceDir } = state;
  await configureMemoryCoreDreamingStateForTests();
  const cfg: NoxilConfig = {
    agents: { defaults: { workspace: workspaceDir }, entries: { main: {} } },
  };
  setRuntimeConfigSnapshot(cfg);
  return {
    stateDir,
    workspaceDir,
    cfg,
    cleanup: async () => {
      await state.restoreEnv();
      resetPluginStateStoreForTests();
      await state.cleanup();
    },
  };
}

export async function seedMemoryForgetSession(
  sessionId: string,
  hookSource?: "gmail" | "webhook",
): Promise<void> {
  const sessionKey = `agent:main:${sessionId}`;
  const entry = { sessionId, updatedAt: 1_000 };
  await patchSessionEntry({
    agentId: "main",
    storePath: path.join(resolveSessionTranscriptsDirForAgent("main"), "sessions.json"),
    sessionKey,
    update: () => entry,
    fallbackEntry: entry,
    replaceEntry: true,
    // Retention workers must not race direct schema setup or reclaim fixture sessions.
    skipMaintenance: true,
  });
  if (hookSource) {
    openNoxilAgentDatabase({ agentId: "main" })
      .db.prepare(
        "UPDATE session_windows SET hook_external_content_source = ? WHERE session_id = ?",
      )
      .run(hookSource, sessionId);
  }
}
