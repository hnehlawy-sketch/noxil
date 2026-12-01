import { vi } from "vitest";
import { closeNoxilStateDatabaseForTest } from "../../state/noxil-state-db.js";

export function cleanupUpdateCommandTest() {
  closeNoxilStateDatabaseForTest();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
}
