import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { closeStateDatabaseForTest } from "../test-utils/database-cleanup.js";
import { withEnvAsync } from "../test-utils/env.js";
import {
  closeNoxilAgentDatabasesAsync,
  openNoxilAgentDatabase,
} from "./noxil-agent-db.js";
import { openNoxilStateDatabase } from "./noxil-state-db.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);
afterEach(async () => {
  vi.restoreAllMocks();
  await closeNoxilAgentDatabasesAsync();
  await closeStateDatabaseForTest();
});

it("prepares both store directories before SQLite creates files and skips existing stores", async () => {
  const root = fs.realpathSync(tempDirs.make("noxil-nocow-open-"));
  await withEnvAsync({ NOXIL_STATE_DIR: root }, async () => {
    vi.spyOn(process, "platform", "get").mockReturnValue("linux");
    const nativeStatfs = fs.statfsSync(root);
    vi.spyOn(fs, "statfsSync").mockReturnValue(Object.assign(nativeStatfs, { type: 0x9123683e }));
    const prepared = new Set<string>();
    const chattr = vi.spyOn(childProcess, "spawnSync").mockImplementation((command, args) => {
      expect(command).toBe("chattr");
      expect(args?.[0]).toBe("+C");
      const directory = String(args?.[1]);
      expect(fs.statSync(directory).isDirectory()).toBe(true);
      expect(fs.readdirSync(directory).filter((name) => name.endsWith(".sqlite"))).toEqual([]);
      prepared.add(directory);
      return { pid: 1, output: [], stdout: "", stderr: "", status: 0, signal: null };
    });
    const state = openNoxilStateDatabase();
    const agent = openNoxilAgentDatabase({ agentId: "main" });
    expect(prepared).toEqual(new Set([path.dirname(state.path), path.dirname(agent.path)]));
    expect(state.db.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
    expect(agent.db.prepare("PRAGMA quick_check").get()).toEqual({ quick_check: "ok" });
    await closeNoxilAgentDatabasesAsync();
    await closeStateDatabaseForTest();
    chattr.mockClear();
    openNoxilStateDatabase();
    openNoxilAgentDatabase({ agentId: "main" });
    expect(chattr).not.toHaveBeenCalled();
  });
});
