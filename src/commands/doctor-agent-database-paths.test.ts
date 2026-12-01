import { afterEach, expect, it } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import {
  closeNoxilAgentDatabasesAsync,
  openNoxilAgentDatabase,
} from "../state/noxil-agent-db.js";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
} from "../state/noxil-state-db.js";
import { listSqliteSidecars } from "../test-utils/store-snapshot.test-support.js";
import { noteDoctorAgentDatabasePathHealth } from "./doctor-agent-database-paths.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);

afterEach(async () => {
  await closeNoxilAgentDatabasesAsync();
  await closeNoxilStateDatabaseAsync();
});

it("takes the repair's write path for a registry no connection holds, leaving no sidecars", async () => {
  const root = tempDirs.make("noxil-doctor-agent-paths-");
  const env = { NOXIL_STATE_DIR: root } as NodeJS.ProcessEnv;
  openNoxilAgentDatabase({ agentId: "main", env });
  await closeNoxilAgentDatabasesAsync();
  await closeNoxilStateDatabaseAsync();
  expect(listSqliteSidecars(root)).toEqual([]);

  // A read-only look would create the WAL sidecars and could not remove them.
  expect(noteDoctorAgentDatabasePathHealth({ env, shouldRepair: true })).toEqual([]);
  closeNoxilStateDatabaseForTest();

  expect(listSqliteSidecars(root)).toEqual([]);
});
