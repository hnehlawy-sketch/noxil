import { afterEach } from "vitest";
import { createTempDirTracker } from "../../test/helpers/temp-dir.js";
import {
  closeNoxilAgentDatabasesAsync,
  closeNoxilAgentDatabasesForTest,
} from "./noxil-agent-db-lifecycle.js";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
} from "./noxil-state-db.js";

/** Release callers before native handles, and native handles before their files. */
export function useAgentDatabaseDirectories(beforeClose: () => void | Promise<void> = () => {}) {
  const directories = createTempDirTracker();
  afterEach(async () => {
    await beforeClose();
    await closeNoxilAgentDatabasesAsync();
    closeNoxilAgentDatabasesForTest();
    await closeNoxilStateDatabaseAsync();
    closeNoxilStateDatabaseForTest();
    directories.cleanup();
  });
  return directories;
}
