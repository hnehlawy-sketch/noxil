import { vi } from "vitest";
import { clearConfigCache } from "../config/config.js";
import { closeNoxilAgentDatabasesForTest } from "../state/noxil-agent-db.js";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
} from "../state/noxil-state-db.js";
import { tempDirs } from "./setup-inference-activate.test-support.js";

export async function resetSetupInferenceState() {
  closeNoxilAgentDatabasesForTest();
  await closeNoxilStateDatabaseAsync();
  closeNoxilStateDatabaseForTest();
  tempDirs.cleanup();
  clearConfigCache();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
}
