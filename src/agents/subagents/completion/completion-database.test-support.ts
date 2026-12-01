import { afterEach, beforeEach, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../../../test/helpers/temp-dir.js";
import { resolvePreferredNoxilTmpDir } from "../../../infra/tmp-noxil-dir.js";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
  openNoxilStateDatabase,
  type NoxilStateDatabase,
} from "../../../state/noxil-state-db.js";
import { subagentRuns } from "../registry/subagent-registry-memory.js";
import { admitCompletionFixtureDatabase } from "./subagent-completion-admission.test-helpers.js";

export function useCompletionDatabase(prefix: string, closed?: () => void) {
  let database: NoxilStateDatabase;
  const tempDirs = useAutoCleanupTempDirTracker(afterEach);
  beforeEach(async () => {
    vi.stubEnv("NOXIL_STATE_DIR", tempDirs.make(prefix, resolvePreferredNoxilTmpDir()));
    database = openNoxilStateDatabase();
    await admitCompletionFixtureDatabase();
  });
  afterEach(async () => {
    await closeNoxilStateDatabaseAsync();
    closed?.();
    subagentRuns.clear();
    closeNoxilStateDatabaseForTest();
    vi.unstubAllEnvs();
  });
  return {
    get value() {
      return database;
    },
    set value(opened: NoxilStateDatabase) {
      database = opened;
    },
  };
}
