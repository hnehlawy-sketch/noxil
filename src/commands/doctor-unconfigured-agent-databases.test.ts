import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import type { NoxilConfig } from "../config/types.noxil.js";
import {
  closeNoxilAgentDatabasesForTest,
  openNoxilAgentDatabase,
} from "../state/noxil-agent-db.js";
import { closeNoxilStateDatabaseForTest } from "../state/noxil-state-db.js";
import { collectRetainedUnconfiguredAgentDatabaseWarnings } from "./doctor-unconfigured-agent-databases.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);

function configWithAgents(...agentIds: string[]): NoxilConfig {
  return {
    agents: {
      ownership: "explicit",
      entries: Object.fromEntries(agentIds.map((id) => [id, {}])),
    },
  };
}

afterEach(() => {
  closeNoxilAgentDatabasesForTest();
  closeNoxilStateDatabaseForTest();
});

describe("unconfigured agent database diagnostics", () => {
  it("reports a custom registered database that is no longer configured", () => {
    const stateDir = fs.realpathSync.native(tempDirs.make("doctor-unconfigured-agent-database-"));
    const env = { NOXIL_STATE_DIR: stateDir };
    const databasePath = path.join(stateDir, "retired.sqlite");
    openNoxilAgentDatabase({ agentId: "retired", env, path: databasePath });
    closeNoxilAgentDatabasesForTest();
    closeNoxilStateDatabaseForTest();

    expect(
      collectRetainedUnconfiguredAgentDatabaseWarnings({
        cfg: configWithAgents("main"),
        env,
      }),
    ).toEqual([
      `- Retained unconfigured agent database "retired" at ${databasePath}. Doctor will not remove it automatically because it may contain retired or manually managed agent state.`,
    ]);
  });

  it("leaves default-layout orphan reporting to the state-directory check", () => {
    const stateDir = fs.realpathSync.native(tempDirs.make("doctor-default-agent-database-"));
    const env = { NOXIL_STATE_DIR: stateDir };
    openNoxilAgentDatabase({ agentId: "retired", env });
    closeNoxilAgentDatabasesForTest();
    closeNoxilStateDatabaseForTest();

    expect(
      collectRetainedUnconfiguredAgentDatabaseWarnings({
        cfg: configWithAgents("main"),
        env,
      }),
    ).toEqual([]);
  });

  it("reports an unreadable agent database registry", () => {
    const stateDir = fs.realpathSync.native(tempDirs.make("doctor-unreadable-registry-"));
    const sqliteDir = path.join(stateDir, "state");
    fs.mkdirSync(sqliteDir);
    fs.writeFileSync(path.join(sqliteDir, "noxil.sqlite"), "not a database");

    expect(
      collectRetainedUnconfiguredAgentDatabaseWarnings({
        cfg: configWithAgents("main"),
        env: { NOXIL_STATE_DIR: stateDir },
      }),
    ).toEqual([expect.stringContaining("Could not inspect retained unconfigured agent databases")]);
  });
});
