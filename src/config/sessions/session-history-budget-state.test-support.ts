import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, vi } from "vitest";
import { resetAgentRunRegistryForTest } from "../../infra/agent-run-registry.js";
import * as tmpDirOwner from "../../infra/tmp-noxil-dir.js";
import {
  closeNoxilAgentDatabasesAsync,
  closeNoxilAgentDatabasesForTest,
} from "../../state/noxil-agent-db.js";
import {
  createNoxilTestState,
  type NoxilTestState,
} from "../../test-utils/noxil-test-state.js";
import { enforceSqliteSessionHistoryDiskBudget } from "./session-history-eviction.js";

export function installHistoryBudgetState(
  prefix: string,
  setup: (state: NoxilTestState, tempDir: string, storePath: string) => void,
  overrideTmp = true,
) {
  let state: NoxilTestState;
  let storePath: string;
  beforeEach(async () => {
    state = await createNoxilTestState({ prefix, layout: "state-only" });
    if (overrideTmp) {
      vi.spyOn(tmpDirOwner, "resolvePreferredNoxilTmpDir").mockReturnValue(state.root);
    }
    const tempDir = state.sessionsDir();
    fs.mkdirSync(tempDir, { recursive: true });
    storePath = path.join(tempDir, "sessions.json");
    setup(state, tempDir, storePath);
  });
  afterEach(async () => {
    resetAgentRunRegistryForTest();
    vi.restoreAllMocks();
    await enforceSqliteSessionHistoryDiskBudget({
      storePath,
      mode: "warn",
      maintenance: { maxDiskBytes: null, highWaterBytes: null },
    });
    await closeNoxilAgentDatabasesAsync();
    closeNoxilAgentDatabasesForTest();
    await state.cleanup();
  });
}
