import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { observeSqliteReadSql } from "../../test/helpers/sqlite-statement-execution-counter.js";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { runDoctorConfigPreflight } from "../commands/doctor-config-preflight.js";
import { withDoctorSqliteMaintenanceLock } from "../commands/doctor-sqlite-maintenance-lock.js";
import { runDoctorStateSqliteCompact } from "../commands/doctor-state-sqlite-compact.js";
import {
  readConfigHealthStateFromStore,
  patchConfigHealthEntryToStore,
} from "../config/io.health-state.js";
import * as stateOwnerHeartbeat from "../infra/gateway-state-owner-heartbeat.js";
import { requireNodeSqlite, resolveImmutableSqliteFileUri } from "../infra/node-sqlite.js";
import {
  captureSqliteDatabaseAdmissions,
  invalidateSqliteDatabaseCleanClose,
  retireSqliteDatabaseAdmissionForPath,
} from "../infra/sqlite-database-admission.js";
import {
  NoxilStateOwnershipError,
  NoxilStateOwnershipMetadataError,
} from "../infra/sqlite-lifecycle-errors.js";
import * as sqliteReadonlyLocation from "../infra/sqlite-snapshot-source.js";
import { sqliteWorkerPreloadEnv } from "../infra/sqlite-worker-preload.test-support.js";
import { withEnvAsync } from "../test-utils/env.js";
import { requireNativeSqliteDatabase } from "../test-utils/native-sqlite.js";
import {
  withArtifactPreservingStateReads,
  withLiveStateReads,
} from "./artifact-preserving-state-reads.js";
import { createDanglingSkillWorkshopReviewIndex } from "./noxil-state-db-corruption.test-support.js";
import { openDoctorStateSchemaReadAdmission } from "./noxil-state-db-doctor-schema.js";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
  openExistingNoxilStateDatabaseReadOnly,
  openNoxilStateDatabase,
  repairNoxilStateDatabaseSchema,
  prepareNoxilStateDatabaseSchema,
  runNoxilStateWriteTransaction,
  withNoxilStateStartupMigrationCheckpointDatabase,
} from "./noxil-state-db.js";
import { resolveNoxilStateSqlitePath } from "./noxil-state-db.paths.js";
import { claimNoxilStateOwnership } from "./noxil-state-ownership-operations.js";
import { assertNoxilStateWriteAllowedAtPath } from "./noxil-state-ownership-preflight.js";
import * as ownershipWorker from "./noxil-state-ownership-worker.js";
import {
  inspectNoxilStateOwnershipAtPath,
  STATE_SUPERVISION_KEY,
} from "./noxil-state-ownership.js";
import { findOpenFixtureFiles } from "./noxil-state-ownership.test-support.js";

const heartbeatExits: Promise<void>[] = [];
beforeEach(() => {
  const start = stateOwnerHeartbeat.startGatewayStateOwnerHeartbeat;
  vi.spyOn(stateOwnerHeartbeat, "startGatewayStateOwnerHeartbeat").mockImplementation((...args) => {
    const heartbeat = start(...args);
    heartbeatExits.push(
      new Promise<void>((resolve) => {
        heartbeat.worker.once("exit", () => resolve());
      }),
    );
    return heartbeat;
  });
});

const tempDirs = useAutoCleanupTempDirTracker((cleanup) => {
  afterEach(async () => {
    try {
      await closeNoxilStateDatabaseAsync();
      closeNoxilStateDatabaseForTest();
      for (const directory of tempDirs.dirs) {
        retireFixtureAdmissions(directory);
      }
      // Synchronous lease release unlinks locks before its heartbeat worker finishes closing them.
      await Promise.all(heartbeatExits);
      const openFiles = findOpenFixtureFiles(tempDirs.dirs);
      assert.deepEqual(openFiles, [], "Fixture files remain open after database cleanup");
      cleanup();
    } finally {
      heartbeatExits.length = 0;
      vi.restoreAllMocks();
    }
  });
});

function retireFixtureAdmissions(root: string): void {
  const entry = fs.lstatSync(root, { throwIfNoEntry: false });
  if (entry?.isDirectory()) {
    for (const name of fs.readdirSync(root)) {
      retireFixtureAdmissions(path.join(root, name));
    }
  } else if (entry?.isFile() && root.endsWith(".sqlite")) {
    retireSqliteDatabaseAdmissionForPath(root);
  }
}

function createEnv(external = false): NodeJS.ProcessEnv {
  return {
    NOXIL_STATE_DIR: tempDirs.make("noxil-state-ownership-"),
    ...(external ? { NOXIL_SUPERVISOR_MODE: "external" } : {}),
  };
}

function withoutExternalMarker(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const next = { ...env };
  delete next.NOXIL_SUPERVISOR_MODE;
  return next;
}

function claimFixture(managerId = "gateway-supervisor") {
  const externalEnv = createEnv(true);
  const ownership = claimNoxilStateOwnership(managerId, { env: externalEnv });
  const databasePath = openNoxilStateDatabase({ env: externalEnv }).path;
  closeNoxilStateDatabaseForTest();
  return { databasePath, externalEnv, ownership, unmarkedEnv: withoutExternalMarker(externalEnv) };
}

// Compare snapshots with Node: Vitest expands every Buffer byte into a JavaScript entry.
function snapshotSqliteFamily(databasePath: string) {
  const directory = path.dirname(databasePath);
  const entries = fs.readdirSync(directory).toSorted();
  return {
    entries,
    files: Object.fromEntries(
      entries.map((entry) => {
        const pathname = path.join(directory, entry);
        const stat = fs.statSync(pathname, { bigint: true });
        return [
          entry,
          {
            bytes: fs.readFileSync(pathname),
            birthtimeNs: stat.birthtimeNs,
            ctimeNs: stat.ctimeNs,
            dev: stat.dev,
            ino: stat.ino,
            mode: stat.mode,
            mtimeNs: stat.mtimeNs,
            size: stat.size,
          },
        ];
      }),
    ),
  };
}

describe("external shared-state ownership", () => {
  it.each([false, true])(
    "reads startup maintenance ownership without copying (external=%s)",
    async (external) => {
      const env = createEnv(external);
      const databasePath = openNoxilStateDatabase({ env }).path;
      if (external) {
        claimNoxilStateOwnership("startup-maintenance", { env });
      }
      await closeNoxilStateDatabaseAsync();
      await withLiveStateReads(() =>
        withDoctorSqliteMaintenanceLock({
          env,
          operation: "startup ownership inspection",
          protectedPaths: [databasePath],
          run: async (authority) => {
            authority.assertCurrent();
            const snapshot = vi.spyOn(sqliteReadonlyLocation, "prepareSqliteReadOnlyLocation");
            const synchronous = vi.spyOn(
              sqliteReadonlyLocation,
              "prepareSqliteReadOnlyLocationSync",
            );
            const admission = assertNoxilStateWriteAllowedAtPath({
              databasePath,
              env: withoutExternalMarker(env),
              openStateSchemaReadAdmission: openDoctorStateSchemaReadAdmission,
            });
            if (external) {
              await expect(admission).rejects.toThrow(NoxilStateOwnershipError);
            } else {
              await expect(admission).resolves.toBeUndefined();
            }
            expect(snapshot).not.toHaveBeenCalled();
            expect(synchronous).not.toHaveBeenCalled();
          },
        }),
      );
    },
  );

  it("returns unowned for a missing path without creating its state tree", async () => {
    const rootDir = tempDirs.make("noxil-state-ownership-missing-");
    const missingStateDir = path.join(rootDir, "missing-state");
    const databasePath = path.join(missingStateDir, "state", "noxil.sqlite");

    expect(fs.existsSync(missingStateDir)).toBe(false);
    expect(inspectNoxilStateOwnershipAtPath(databasePath)).toBeNull();
    expect(fs.existsSync(missingStateDir)).toBe(false);
    await assertNoxilStateWriteAllowedAtPath({ databasePath });
    expect(fs.existsSync(missingStateDir)).toBe(false);
  });

  it("rejects canceled ownership admission before orphan recovery or staging", async () => {
    const env = createEnv();
    const databasePath = resolveNoxilStateSqlitePath(env);
    fs.mkdirSync(path.dirname(databasePath), { recursive: true });
    fs.writeFileSync(`${databasePath}-wal`, Buffer.alloc(64, 1));
    const before = snapshotSqliteFamily(databasePath);
    const controller = new AbortController();
    const reason = new Error("ownership admission stopped");
    controller.abort(reason);
    const snapshot = vi.spyOn(sqliteReadonlyLocation, "prepareSqliteReadOnlyLocation");
    try {
      const options = { databasePath, env, signal: controller.signal };
      await expect(assertNoxilStateWriteAllowedAtPath(options)).rejects.toBe(reason);
      expect(snapshot).not.toHaveBeenCalled();
      assert.deepStrictEqual(snapshotSqliteFamily(databasePath), before);
    } finally {
      snapshot.mockRestore();
    }
  });

  it.each([
    { mode: "unmarked", external: false, recoverOrphanedSidecars: undefined },
    { mode: "external preview", external: true, recoverOrphanedSidecars: false },
  ])("cleans an adopted snapshot when $mode ownership admission stops", async (scenario) => {
    const env = createEnv(scenario.external);
    const databasePath = openNoxilStateDatabase({ env }).path;
    closeNoxilStateDatabaseForTest();
    const before = snapshotSqliteFamily(databasePath);
    const controller = new AbortController();
    const reason = new Error("ownership admission stopped after snapshot");
    const prepare = sqliteReadonlyLocation.prepareSqliteReadOnlyLocation;
    let prepared: Awaited<ReturnType<typeof prepare>> | undefined;
    const snapshot = vi
      .spyOn(sqliteReadonlyLocation, "prepareSqliteReadOnlyLocation")
      .mockImplementationOnce(async (pathname, options) => {
        prepared = await prepare(pathname, options);
        controller.abort(reason);
        return prepared;
      });
    try {
      const options = {
        databasePath,
        env,
        recoverOrphanedSidecars: scenario.recoverOrphanedSidecars,
        openStateSchemaReadAdmission: () => () => {},
        signal: controller.signal,
      };
      await expect(assertNoxilStateWriteAllowedAtPath(options)).rejects.toBe(reason);
      expect(prepared).toBeDefined();
      expect(fs.existsSync(path.dirname(prepared!.location))).toBe(false);
      assert.deepStrictEqual(snapshotSqliteFamily(databasePath), before);
    } finally {
      snapshot.mockRestore();
      prepared?.cleanup();
    }
  });

  it.each([
    { external: false, live: false },
    { external: true, live: false },
    { external: false, live: true },
    { external: true, live: true },
  ])(
    "reads active WAL ownership without copying the database (external=$external, live=$live)",
    async ({ external, live }) => {
      const root = tempDirs.make("ownership-native-reader-");
      const databasePath = path.join(root, "state.sqlite");
      const preload = path.join(root, "forbid-copy.cjs");
      fs.writeFileSync(
        preload,
        `const fs = require('node:fs'); fs.fsyncSync = () => { throw new Error('ownership inspection copied the database'); }; require('node:module').syncBuiltinESMExports();`,
      );
      const database = new (requireNodeSqlite().DatabaseSync)(databasePath);
      database.exec(
        "PRAGMA journal_mode=WAL; CREATE TABLE config_machine_state(state_key TEXT PRIMARY KEY,value_json TEXT,updated_at_ms INTEGER);",
      );
      if (external) {
        database.prepare("INSERT INTO config_machine_state VALUES(?,?,1)").run(
          STATE_SUPERVISION_KEY,
          JSON.stringify({
            version: 1,
            mode: "external",
            managerId: "live-manager",
            claimedAt: 1,
          }),
        );
      }
      const main = fs.readFileSync(databasePath);
      const wal = fs.readFileSync(databasePath + "-wal");
      database.exec("BEGIN IMMEDIATE;");
      try {
        await withEnvAsync(sqliteWorkerPreloadEnv(preload), async () => {
          const read = () => assertNoxilStateWriteAllowedAtPath({ databasePath, env: {} });
          const admission = live ? withLiveStateReads(read) : read();
          if (external) {
            await expect(admission).rejects.toThrow(NoxilStateOwnershipError);
          } else {
            await expect(admission).resolves.toBeUndefined();
          }
        });
        expect(database.isTransaction).toBe(true);
        expect(fs.readFileSync(databasePath)).toEqual(main);
        expect(fs.readFileSync(databasePath + "-wal")).toEqual(wal);
      } finally {
        database.exec("ROLLBACK;");
        database.close();
      }
    },
  );

  it("preserves typed malformed metadata refusal from the native ownership worker", async () => {
    const root = tempDirs.make("ownership-native-malformed-");
    const databasePath = path.join(root, "state.sqlite");
    const database = new (requireNodeSqlite().DatabaseSync)(databasePath);
    database.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE config_machine_state(state_key TEXT PRIMARY KEY,value_json TEXT); INSERT INTO config_machine_state VALUES('gateway.supervision','not-json');",
    );
    try {
      const admission = assertNoxilStateWriteAllowedAtPath({ databasePath });
      await expect(admission).rejects.toBeInstanceOf(NoxilStateOwnershipMetadataError);
      await expect(admission).rejects.toThrow("reserved value is not valid JSON");
      expect(
        database.prepare("SELECT value_json FROM config_machine_state").get()?.value_json,
      ).toBe("not-json");
    } finally {
      database.close();
    }
  });

  it("rejects cancellation after the native ownership worker settles", async () => {
    const root = tempDirs.make("ownership-native-cancel-");
    const databasePath = path.join(root, "state.sqlite");
    const database = new (requireNodeSqlite().DatabaseSync)(databasePath);
    database.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE config_machine_state(state_key TEXT PRIMARY KEY,value_json TEXT);",
    );
    const controller = new AbortController();
    const reason = new Error("ownership worker stopped");
    const run = ownershipWorker.inspectNoxilStateOwnershipWithWorker;
    const worker = vi
      .spyOn(ownershipWorker, "inspectNoxilStateOwnershipWithWorker")
      .mockImplementationOnce(async (pathname, signal) => {
        const result = await run(pathname, signal);
        controller.abort(reason);
        return result;
      });
    try {
      await expect(
        assertNoxilStateWriteAllowedAtPath({ databasePath, signal: controller.signal }),
      ).rejects.toBe(reason);
      expect(worker).toHaveBeenCalledWith(databasePath, controller.signal);
    } finally {
      worker.mockRestore();
      database.close();
    }
  });

  it("refuses unauthorized Doctor admission before staging a public snapshot", async () => {
    const fixture = claimFixture();
    const home = tempDirs.make("noxil-state-ownership-doctor-");
    const snapshotStaging = vi.spyOn(sqliteReadonlyLocation, "prepareSqliteReadOnlyLocationSync");
    const runPreflight = async (env: NodeJS.ProcessEnv) =>
      await withEnvAsync(
        {
          HOME: home,
          NOXIL_CONFIG_PATH: path.join(home, "noxil.json"),
          NOXIL_PROFILE: undefined,
          NOXIL_STATE_DIR: env.NOXIL_STATE_DIR,
          NOXIL_SUPERVISOR_MODE: env.NOXIL_SUPERVISOR_MODE,
        },
        async () =>
          await runDoctorConfigPreflight({
            invalidConfigNote: false,
            migrateLegacyConfig: false,
            migrateState: true,
            observe: false,
          }),
      );
    try {
      await expect(runPreflight(fixture.unmarkedEnv)).rejects.toThrow(NoxilStateOwnershipError);
      expect(snapshotStaging).not.toHaveBeenCalled();
      await expect(runPreflight(fixture.externalEnv)).resolves.toBeDefined();
    } finally {
      snapshotStaging.mockRestore();
    }
  });

  it("reads ownership from a WAL when the SHM index is absent", () => {
    const env = createEnv(true);
    const databasePath = openNoxilStateDatabase({ env }).path;
    closeNoxilStateDatabaseForTest();
    const { DatabaseSync } = requireNodeSqlite();
    const writer = new DatabaseSync(databasePath);
    try {
      writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
      const ownership = {
        version: 1,
        mode: "external",
        managerId: "wal-only-manager",
        claimedAt: 1,
      } as const;
      writer
        .prepare(
          "INSERT INTO config_machine_state (state_key, value_json, updated_at_ms) VALUES (?, ?, ?)",
        )
        .run(STATE_SUPERVISION_KEY, JSON.stringify(ownership), ownership.claimedAt);

      const copyDir = tempDirs.make("noxil-state-ownership-wal-only-");
      const copyPath = path.join(copyDir, "noxil.sqlite");
      fs.copyFileSync(databasePath, copyPath);
      fs.copyFileSync(`${databasePath}-wal`, `${copyPath}-wal`);
      expect(fs.existsSync(`${copyPath}-shm`)).toBe(false);

      expect(inspectNoxilStateOwnershipAtPath(copyPath)).toEqual(ownership);
    } finally {
      writer.close();
    }
  });

  it("rejects unmarked WAL ownership without modifying the SQLite family", async () => {
    const env = createEnv(true);
    const databasePath = openNoxilStateDatabase({ env }).path;
    closeNoxilStateDatabaseForTest();
    const { DatabaseSync } = requireNodeSqlite();
    const writer = new DatabaseSync(databasePath);
    const ownership = {
      version: 1,
      mode: "external",
      managerId: "wal-only-manager",
      claimedAt: 1,
    } as const;
    const copyDir = tempDirs.make("noxil-state-ownership-wal-rejection-");
    const copyPath = path.join(copyDir, "noxil.sqlite");
    try {
      writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
      writer
        .prepare(
          "INSERT INTO config_machine_state (state_key, value_json, updated_at_ms) VALUES (?, ?, ?)",
        )
        .run(STATE_SUPERVISION_KEY, JSON.stringify(ownership), ownership.claimedAt);
      fs.copyFileSync(databasePath, copyPath);
      fs.copyFileSync(`${databasePath}-wal`, `${copyPath}-wal`);
    } finally {
      writer.close();
    }

    expect(fs.existsSync(`${copyPath}-shm`)).toBe(false);
    const before = snapshotSqliteFamily(copyPath);
    await expect(
      assertNoxilStateWriteAllowedAtPath({
        databasePath: copyPath,
        env: withoutExternalMarker(env),
      }),
    ).rejects.toThrow(NoxilStateOwnershipError);
    assert.deepStrictEqual(snapshotSqliteFamily(copyPath), before);
  });

  it("keeps its snapshot stable when a WAL appears after capture", () => {
    const env = createEnv(true);
    const databasePath = openNoxilStateDatabase({ env }).path;
    closeNoxilStateDatabaseForTest();
    const ownership = {
      version: 1,
      mode: "external",
      managerId: "transition-manager",
      claimedAt: 2,
    } as const;
    const { DatabaseSync } = requireNodeSqlite();
    const prepare = sqliteReadonlyLocation.prepareSqliteReadOnlyLocationSync;
    let writer: InstanceType<typeof DatabaseSync> | undefined;
    let injected = false;
    const snapshot = vi
      .spyOn(sqliteReadonlyLocation, "prepareSqliteReadOnlyLocationSync")
      .mockImplementationOnce((pathname) => {
        const prepared = prepare(pathname);
        writer = new DatabaseSync(databasePath);
        writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;");
        writer
          .prepare(
            "INSERT INTO config_machine_state (state_key, value_json, updated_at_ms) VALUES (?, ?, ?)",
          )
          .run(STATE_SUPERVISION_KEY, JSON.stringify(ownership), ownership.claimedAt);
        injected = true;
        return prepared;
      });

    try {
      expect(inspectNoxilStateOwnershipAtPath(databasePath)).toBeNull();
      expect(injected).toBe(true);
      expect(inspectNoxilStateOwnershipAtPath(databasePath)).toEqual(ownership);
    } finally {
      snapshot.mockRestore();
      writer?.close();
    }
  });

  it("does not expose rolled-back ownership from a rollback-journal race", () => {
    const env = createEnv();
    const databasePath = openNoxilStateDatabase({ env }).path;
    closeNoxilStateDatabaseForTest();
    const { DatabaseSync, StatementSync } = requireNodeSqlite();
    const writer = new DatabaseSync(databasePath);
    writer.exec(
      "PRAGMA journal_mode = DELETE; PRAGMA synchronous = FULL; " +
        "PRAGMA cache_size = 2; PRAGMA cache_spill = ON; " +
        "CREATE TABLE rollback_race_pressure (payload TEXT NOT NULL) STRICT;",
    );
    const baselineOwnership = {
      version: 1 as const,
      mode: "external" as const,
      managerId: "baseline-supervisor",
      claimedAt: 1,
    };
    const transientOwnership = {
      version: 1 as const,
      mode: "external" as const,
      managerId: "rollback-race-supervisor",
      claimedAt: 2,
    };
    const payload = JSON.stringify("x".repeat(8192));
    writer.exec("BEGIN IMMEDIATE;");
    const writeOwnership = writer.prepare(
      `INSERT INTO config_machine_state (state_key, value_json, updated_at_ms)
       VALUES (?, ?, ?)
       ON CONFLICT(state_key) DO UPDATE SET
         value_json = excluded.value_json, updated_at_ms = excluded.updated_at_ms`,
    );
    writeOwnership.run(
      STATE_SUPERVISION_KEY,
      JSON.stringify(baselineOwnership),
      baselineOwnership.claimedAt,
    );
    const insertPressure = writer.prepare("INSERT INTO rollback_race_pressure VALUES (?)");
    writer.exec("COMMIT;");
    const originalGet = Object.getOwnPropertyDescriptor(StatementSync.prototype, "get")?.value as
      | ((
          this: import("node:sqlite").StatementSync,
          ...params: unknown[]
        ) => Record<string, import("node:sqlite").SQLOutputValue> | undefined)
      | undefined;
    if (!originalGet) {
      throw new Error("StatementSync.get descriptor is unavailable");
    }
    let transactionStarted = false;
    let transientOwnershipObserved = false;
    const get = vi.spyOn(StatementSync.prototype, "get").mockImplementation(function (
      this: import("node:sqlite").StatementSync,
      ...params: unknown[]
    ) {
      if (!transactionStarted && params[0] === STATE_SUPERVISION_KEY) {
        transactionStarted = true;
        writer.exec("BEGIN IMMEDIATE;");
        writeOwnership.run(
          STATE_SUPERVISION_KEY,
          JSON.stringify(transientOwnership),
          transientOwnership.claimedAt,
        );
        // Fresh pages force cache misses even when SQLite's global cache retains existing rows.
        // Use another B-tree after releasing the ownership cursor; rollback discards these pages.
        for (let index = 0; index < 256; index += 1) {
          insertPressure.run(payload);
        }
        const racedReader = new DatabaseSync(resolveImmutableSqliteFileUri(databasePath), {
          readOnly: true,
        });
        try {
          const result = originalGet.call(
            racedReader.prepare(
              "SELECT value_json FROM config_machine_state WHERE state_key = ? LIMIT 1",
            ),
            STATE_SUPERVISION_KEY,
          );
          transientOwnershipObserved =
            (result as { value_json?: unknown } | undefined)?.value_json ===
            JSON.stringify(transientOwnership);
          writer.exec("ROLLBACK;");
          return originalGet.apply(this, params);
        } finally {
          racedReader.close();
        }
      }
      return originalGet.apply(this, params);
    });

    try {
      const inspected = inspectNoxilStateOwnershipAtPath(databasePath);
      expect(transactionStarted).toBe(true);
      expect(transientOwnershipObserved).toBe(true);
      expect(inspected).toEqual(baselineOwnership);
    } finally {
      get.mockRestore();
      if (writer.isTransaction) {
        writer.exec("ROLLBACK;");
      }
      writer.close();
    }
  });

  it("inspects consolidated ownership without modifying its SQLite family or state tree", () => {
    const fixture = claimFixture();
    const stateDir = fixture.externalEnv.NOXIL_STATE_DIR;
    if (!stateDir) {
      throw new Error("ownership fixture state directory is unavailable");
    }
    fs.rmSync(path.join(stateDir, "tmp"), { force: true, recursive: true });
    expect(fs.readdirSync(stateDir).toSorted()).toEqual(["client", "state"]);
    const before = snapshotSqliteFamily(fixture.databasePath);

    if (process.platform !== "win32") {
      fs.chmodSync(stateDir, 0o500);
    }
    try {
      expect(inspectNoxilStateOwnershipAtPath(fixture.databasePath)).toEqual(fixture.ownership);
    } finally {
      if (process.platform !== "win32") {
        fs.chmodSync(stateDir, 0o700);
      }
    }

    assert.deepStrictEqual(snapshotSqliteFamily(fixture.databasePath), before);
    expect(fs.readdirSync(stateDir).toSorted()).toEqual(["client", "state"]);
  });

  it("requires the external marker and makes claims idempotent only for one manager", () => {
    const env = createEnv();
    expect(() => claimNoxilStateOwnership("gateway-supervisor", { env })).toThrow(
      /NOXIL_SUPERVISOR_MODE=external/u,
    );
    const externalEnv = { ...env, NOXIL_SUPERVISOR_MODE: "external" };
    const first = claimNoxilStateOwnership("gateway-supervisor", { env: externalEnv });
    expect(claimNoxilStateOwnership("gateway-supervisor", { env: externalEnv })).toEqual(first);
    expect(
      inspectNoxilStateOwnershipAtPath(openNoxilStateDatabase({ env: externalEnv }).path),
    ).toEqual(first);
    expect(() => claimNoxilStateOwnership("replacement-manager", { env: externalEnv })).toThrow(
      /already claimed by external manager gateway-supervisor/u,
    );
  });

  it("refuses unmarked writable opens before changing the SQLite family", () => {
    const fixture = claimFixture();
    const pending = openNoxilStateDatabase({ env: fixture.externalEnv });
    pending.db.exec(`
      ALTER TABLE worktrees DROP COLUMN run_end_cleanup_json;
      DROP INDEX idx_task_runs_runtime_run;
    `);
    closeNoxilStateDatabaseForTest();
    if (process.platform !== "win32") {
      fs.chmodSync(fixture.databasePath, 0o666);
    }
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      expect(fs.existsSync(`${fixture.databasePath}${suffix}`)).toBe(false);
    }
    const before = snapshotSqliteFamily(fixture.databasePath);

    expect(() => openNoxilStateDatabase({ env: fixture.unmarkedEnv })).toThrow(
      NoxilStateOwnershipError,
    );

    assert.deepStrictEqual(snapshotSqliteFamily(fixture.databasePath), before);
    for (const suffix of ["-wal", "-shm", "-journal"]) {
      expect(fs.existsSync(`${fixture.databasePath}${suffix}`)).toBe(false);
    }
    const repaired = openNoxilStateDatabase({ env: fixture.externalEnv });
    expect(repaired.db.isOpen).toBe(true);
    expect(repaired.db.prepare("PRAGMA table_info(worktrees)").all()).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: "run_end_cleanup_json" })]),
    );
    expect(
      repaired.db
        .prepare("SELECT 1 FROM sqlite_schema WHERE type = 'index' AND name = ?")
        .get("idx_task_runs_runtime_run"),
    ).toBeDefined();
  });

  it.each(
    (["SDK sync", "Doctor async"] as const).flatMap((reader) =>
      [false, true].map((dangling) => ({ reader, dangling })),
    ),
  )(
    "fences a claim after schema preparation ($reader, dangling: $dangling)",
    async ({ reader, dangling }) => {
      const env = createEnv();
      const databasePath = openNoxilStateDatabase({ env }).path;
      closeNoxilStateDatabaseForTest();
      const { DatabaseSync } = requireNodeSqlite();
      if (dangling) {
        createDanglingSkillWorkshopReviewIndex(databasePath);
      }

      const originalExec = Object.getOwnPropertyDescriptor(DatabaseSync.prototype, "exec")
        ?.value as ((this: import("node:sqlite").DatabaseSync, sql: string) => void) | undefined;
      if (!originalExec) {
        throw new Error("DatabaseSync.exec descriptor is unavailable");
      }
      let immediateTransactionCount = 0;
      const exec = vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (
        this: import("node:sqlite").DatabaseSync,
        sql: string,
      ) {
        if (sql === "BEGIN IMMEDIATE" && ++immediateTransactionCount === 1) {
          using claimant = new DatabaseSync(databasePath);
          claimant.enableDefensive?.(false);
          claimant.exec("PRAGMA writable_schema = ON;");
          claimant
            .prepare(
              `INSERT INTO config_machine_state (state_key, value_json, updated_at_ms)
               VALUES (?, ?, ?)`,
            )
            .run(
              STATE_SUPERVISION_KEY,
              JSON.stringify({
                version: 1,
                mode: "external",
                managerId: "race-manager",
                claimedAt: 1,
              }),
              1,
            );
        }
        return originalExec.call(this, sql);
      });

      try {
        if (reader === "Doctor async") {
          await expect(prepareNoxilStateDatabaseSchema({ env }, "doctor")).rejects.toThrow(
            NoxilStateOwnershipError,
          );
        } else {
          expect(() => repairNoxilStateDatabaseSchema({ env })).toThrow(
            NoxilStateOwnershipError,
          );
        }
      } finally {
        exec.mockRestore();
      }
      expect(immediateTransactionCount).toBe(1);

      using verify = new DatabaseSync(databasePath, { readOnly: true });
      verify.enableDefensive?.(false);
      verify.exec("PRAGMA writable_schema = ON;");
      const index = verify
        .prepare("SELECT rootpage FROM sqlite_schema WHERE type = 'index' AND name = ?")
        .get("idx_skill_workshop_collection_reviews_workspace_time");
      expect(Boolean(index)).toBe(dangling);
    },
  );

  it("fences a claim made during a canonical current-schema cold open", () => {
    const env = createEnv();
    const { path: databasePath, db: seeded } = openNoxilStateDatabase({ env });
    const databaseLocation = requireNativeSqliteDatabase(seeded).location();
    closeNoxilStateDatabaseForTest();
    retireFixtureAdmissions(databasePath);
    fs.renameSync(databasePath, `${databasePath}.seed`);
    fs.copyFileSync(`${databasePath}.seed`, databasePath);
    const { DatabaseSync } = requireNodeSqlite();
    const originalExec = Object.getOwnPropertyDescriptor(DatabaseSync.prototype, "exec")?.value as
      | ((this: import("node:sqlite").DatabaseSync, sql: string) => void)
      | undefined;
    if (!originalExec) {
      throw new Error("DatabaseSync.exec descriptor is unavailable");
    }
    let claimInjected = false;
    const validating = new Set<import("node:sqlite").DatabaseSync>();
    const exec = vi.spyOn(DatabaseSync.prototype, "exec").mockImplementation(function (
      this: import("node:sqlite").DatabaseSync,
      sql: string,
    ) {
      if (!validating.size && sql === "BEGIN" && this.location() === databaseLocation) {
        validating.add(this);
      }
      originalExec.call(this, sql);
      if (!claimInjected && validating.has(this) && sql === "COMMIT") {
        claimInjected = true;
        claimNoxilStateOwnership("race-manager", {
          path: databasePath,
          env: { ...env, NOXIL_SUPERVISOR_MODE: "external" },
        });
      }
    });

    try {
      expect(() => openNoxilStateDatabase({ env })).toThrow(NoxilStateOwnershipError);
    } finally {
      exec.mockRestore();
    }
    expect(claimInjected).toBe(true);
  });

  it("reuses admitted ownership and fences cached handles after the owner commits a claim", () => {
    const externalEnv = createEnv(true);
    const unmarkedEnv = withoutExternalMarker(externalEnv);
    const opened = openNoxilStateDatabase({ env: unmarkedEnv });
    const reads = observeSqliteReadSql(requireNodeSqlite().StatementSync.prototype);
    try {
      expect(openNoxilStateDatabase({ env: unmarkedEnv })).toBe(opened);
      expect(openNoxilStateDatabase({ env: unmarkedEnv, database: opened })).toBe(opened);
      runNoxilStateWriteTransaction(() => undefined, { env: unmarkedEnv, database: opened });
      expect(reads.queries.filter((sql) => /FROM config_machine_state/u.test(sql))).toEqual([]);
    } finally {
      reads.restore();
    }

    const ownership = claimNoxilStateOwnership("late-supervisor", { env: externalEnv });
    const write = vi.fn();
    expect(() => openNoxilStateDatabase({ env: unmarkedEnv })).toThrow(
      NoxilStateOwnershipError,
    );
    expect(() => openNoxilStateDatabase({ env: unmarkedEnv, database: opened })).toThrow(
      NoxilStateOwnershipError,
    );
    expect(() => runNoxilStateWriteTransaction(write, { env: unmarkedEnv })).toThrow(
      NoxilStateOwnershipError,
    );
    expect(() =>
      runNoxilStateWriteTransaction(write, {
        env: unmarkedEnv,
        database: opened,
      }),
    ).toThrow(NoxilStateOwnershipError);
    expect(write).not.toHaveBeenCalled();
    expect(openNoxilStateDatabase({ env: externalEnv })).toBe(opened);
    expect(inspectNoxilStateOwnershipAtPath(opened.path)).toEqual(ownership);
  });

  it("reports checkpoint failure and lets the same durable claim retry", () => {
    const env = createEnv(true);
    const database = openNoxilStateDatabase({ env });
    const checkpoint = vi.spyOn(database.walMaintenance, "checkpoint").mockReturnValueOnce(false);

    expect(() => claimNoxilStateOwnership("gateway-supervisor", { env })).toThrow(
      /ownership was committed.*checkpoint failed/iu,
    );
    checkpoint.mockRestore();
    const ownership = claimNoxilStateOwnership("gateway-supervisor", { env });
    expect(inspectNoxilStateOwnershipAtPath(database.path)).toEqual(ownership);
  });

  it("fails closed when unmarked and lets an external claim repair malformed metadata", async () => {
    const env = createEnv(true);
    const database = openNoxilStateDatabase({ env });
    database.db
      .prepare(
        "INSERT INTO config_machine_state (state_key, value_json, updated_at_ms) VALUES (?, ?, ?)",
      )
      .run(STATE_SUPERVISION_KEY, '{"version":1,"mode":"external"}', Date.now());
    database.db.exec("ALTER TABLE worktrees DROP COLUMN run_end_cleanup_json;");
    const owners = captureSqliteDatabaseAdmissions(undefined, { location: database.path });
    assert.equal(owners.length, 1);
    const [owner] = owners;
    assert(owner);
    await closeNoxilStateDatabaseAsync();
    closeNoxilStateDatabaseForTest();
    retireSqliteDatabaseAdmissionForPath(database.path);
    assert.throws(() => fs.fstatSync(owner.descriptor), { code: "EBADF" });
    // Persisted startup damage gets a new physical admission, not a live foreign edit.
    fs.copyFileSync(database.path, `${database.path}.startup`);
    fs.renameSync(`${database.path}.startup`, database.path);

    expect(() => openNoxilStateDatabase({ env: withoutExternalMarker(env) })).toThrow(
      NoxilStateOwnershipMetadataError,
    );
    expect(() => openNoxilStateDatabase({ env })).toThrow(NoxilStateOwnershipMetadataError);
    const ownership = claimNoxilStateOwnership("gateway-supervisor", { env });
    expect(inspectNoxilStateOwnershipAtPath(database.path)).toEqual(ownership);
    expect(
      openNoxilStateDatabase({ env }).db.prepare("PRAGMA table_info(worktrees)").all(),
    ).toEqual(expect.arrayContaining([expect.objectContaining({ name: "run_end_cleanup_json" })]));
  });

  it("does not repair malformed ownership before blocking schema drift", () => {
    const env = createEnv(true);
    const database = openNoxilStateDatabase({ env });
    const malformed = '{"version":1,"mode":"external"}';
    database.db
      .prepare(
        "INSERT INTO config_machine_state (state_key, value_json, updated_at_ms) VALUES (?, ?, ?)",
      )
      .run(STATE_SUPERVISION_KEY, malformed, Date.now());
    database.db.exec(
      "ALTER TABLE worktrees ADD COLUMN unexpected_claim_column TEXT DEFAULT 'legacy';",
    );
    const databasePath = database.path;
    closeNoxilStateDatabaseForTest();

    expect(() => claimNoxilStateOwnership("gateway-supervisor", { env })).toThrow(
      /column definitions differ for worktrees/u,
    );
    const { DatabaseSync } = requireNodeSqlite();
    const raw = new DatabaseSync(databasePath, { readOnly: true });
    try {
      expect(
        raw
          .prepare("SELECT value_json FROM config_machine_state WHERE state_key = ?")
          .get(STATE_SUPERVISION_KEY),
      ).toEqual({ value_json: malformed });
    } finally {
      raw.close();
    }
  });

  it("fences state repair and config health writes while allowing health reads", async () => {
    const fixture = claimFixture();
    // Maintenance can discard derived seal proof before refusing a database write.
    invalidateSqliteDatabaseCleanClose(fixture.databasePath);
    if (process.platform !== "win32") {
      fs.chmodSync(fixture.databasePath, 0o666);
    }
    const before = snapshotSqliteFamily(fixture.databasePath);
    expect(() => repairNoxilStateDatabaseSchema({ env: fixture.unmarkedEnv })).toThrow(
      NoxilStateOwnershipError,
    );
    await expect(prepareNoxilStateDatabaseSchema({ env: fixture.unmarkedEnv })).rejects.toThrow(
      NoxilStateOwnershipError,
    );
    expect(() =>
      withNoxilStateStartupMigrationCheckpointDatabase(() => undefined, {
        env: fixture.unmarkedEnv,
      }),
    ).toThrow(NoxilStateOwnershipError);
    await expect(runDoctorStateSqliteCompact({ env: fixture.unmarkedEnv })).rejects.toThrow(
      NoxilStateOwnershipError,
    );
    const healthDeps = {
      env: fixture.unmarkedEnv,
      homedir: () => fixture.unmarkedEnv.NOXIL_STATE_DIR ?? "",
      logger: { warn: () => undefined },
    };
    expect(
      withArtifactPreservingStateReads(() => readConfigHealthStateFromStore(healthDeps)),
    ).toEqual({ entries: {} });
    const afterRead = snapshotSqliteFamily(fixture.databasePath);
    expect(afterRead.entries).toEqual(before.entries);
    assert.deepStrictEqual(afterRead, before);
    expect(() =>
      patchConfigHealthEntryToStore(healthDeps, "/tmp/noxil.json", {
        lastObservedSuspiciousSignature: "test",
      }),
    ).toThrow(NoxilStateOwnershipError);
    const afterWrite = snapshotSqliteFamily(fixture.databasePath);
    expect(afterWrite.entries).toEqual(before.entries);
    assert.deepStrictEqual(afterWrite, before);
  });

  it("allows read-only access without the external marker", async () => {
    const fixture = claimFixture();
    const database = await openExistingNoxilStateDatabaseReadOnly({ env: fixture.unmarkedEnv });
    expect(database?.db.isOpen).toBe(true);
    database?.walMaintenance.close();
  });
});
