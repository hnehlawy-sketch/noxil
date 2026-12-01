import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as registryListing from "../state/noxil-agent-db-registry-listing.js";
import {
  closeNoxilAgentDatabasesForTest,
  openNoxilAgentDatabase,
} from "../state/noxil-agent-db.js";
import { NOXIL_STATE_SCHEMA_VERSION } from "../state/noxil-state-db-contract.js";
import {
  closeNoxilStateDatabaseForTest,
  openNoxilStateDatabase,
} from "../state/noxil-state-db.js";
import { resolveNoxilStateSqlitePath } from "../state/noxil-state-db.paths.js";
import {
  createNoxilTestState,
  type NoxilTestState,
} from "../test-utils/noxil-test-state.js";
import { requireNodeSqlite } from "./node-sqlite.js";
import * as snapshotSource from "./sqlite-snapshot-source.js";
import { verifyUpdateStateConsistency } from "./update-data-at-risk.js";
import { describeRecordedDataAtRisk } from "./update-run-data-at-risk.js";
import { createUpdateRun, getUpdateRun, recordUpdateRunStep } from "./update-run-ledger.js";
import { updateRunStepsFromResultStep } from "./update-run-step.js";

let state: NoxilTestState;
beforeEach(async () => {
  state = await createNoxilTestState({ label: "update-data-at-risk" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  closeNoxilAgentDatabasesForTest();
  closeNoxilStateDatabaseForTest();
  await state.cleanup();
});

const verify = () =>
  verifyUpdateStateConsistency({ env: process.env, formatCommand: (command) => command });

function setStateUserVersion(version: number) {
  closeNoxilStateDatabaseForTest();
  const { DatabaseSync } = requireNodeSqlite();
  const database = new DatabaseSync(resolveNoxilStateSqlitePath(process.env));
  try {
    database.exec(`PRAGMA user_version = ${version}`);
  } finally {
    database.close();
  }
}

it("reads current state in place beside an open write transaction", async () => {
  openNoxilStateDatabase();
  const copies = vi.spyOn(snapshotSource, "prepareSqliteReadOnlyLocation");
  const { DatabaseSync } = requireNodeSqlite();
  const writer = new DatabaseSync(resolveNoxilStateSqlitePath(process.env));
  try {
    writer.exec("BEGIN IMMEDIATE");

    await expect(verify()).resolves.toMatchObject({ status: "consistent" });
  } finally {
    writer.exec("ROLLBACK");
    writer.close();
  }
  // The in-process copy path stays unused; the child reads the source in one transaction.
  expect(copies).not.toHaveBeenCalled();
});

it("refuses state written at a newer schema than this build supports", async () => {
  openNoxilStateDatabase();
  setStateUserVersion(NOXIL_STATE_SCHEMA_VERSION + 1);

  const verdict = await verify();

  expect(verdict).toMatchObject({ status: "inconsistent" });
  expect(verdict.detail).toContain(`schema ${NOXIL_STATE_SCHEMA_VERSION + 1}`);
  expect(verdict.status !== "consistent" && verdict.nextAction).toContain("`noxil update`");
});

it("refuses state whose migration to this build did not finish", async () => {
  openNoxilStateDatabase();
  setStateUserVersion(NOXIL_STATE_SCHEMA_VERSION - 1);

  const verdict = await verify();

  expect(verdict).toMatchObject({ status: "inconsistent" });
  expect(verdict.status !== "consistent" && verdict.nextAction).toContain(
    "`noxil doctor --fix`",
  );
  expect(verdict.detail).toContain("migration did not finish");
});

it("refuses while an interrupted state restore is still on disk", async () => {
  openNoxilStateDatabase();
  closeNoxilStateDatabaseForTest();
  const directory = path.dirname(resolveNoxilStateSqlitePath(process.env));
  await fs.mkdir(path.join(directory, ".noxil-restore-interrupted"));

  const verdict = await verify();

  expect(verdict).toMatchObject({ status: "inconsistent" });
  expect(verdict.detail).toContain("Interrupted shared-database publication");
  expect(verdict.status !== "consistent" && verdict.nextAction).toContain(
    "repair-and-recovery#interrupted-state-restore",
  );
});

it("resolves a mark that records live Doctor writers only after Doctor held the state", async () => {
  openNoxilStateDatabase();
  const check = (writersExcluded?: true) =>
    verifyUpdateStateConsistency({
      env: process.env,
      formatCommand: (command) => command,
      marks: [{ runId: "run-1", mark: "active-mutation" }],
      ...(writersExcluded ? { writersExcluded } : {}),
    });

  // Schemas alone cannot show the writers exited; Doctor's maintenance admission settles it.
  await expect(check()).resolves.toMatchObject({ status: "unverifiable", finishable: true });
  await expect(check(true)).resolves.toMatchObject({ status: "consistent" });
});

it.each(["shared", "agent"] as const)(
  "refuses when the marked update's database rollback left a migrated %s database behind",
  async (store) => {
    openNoxilStateDatabase();
    // A rollback moves each migrated database aside beside its own file before restoring;
    // a configured agent store can live outside the state directory.
    const storePath =
      store === "shared"
        ? resolveNoxilStateSqlitePath(process.env)
        : openNoxilAgentDatabase({
            agentId: "external",
            path: state.path("external-store", "noxil-agent.sqlite"),
          }).path;
    closeNoxilAgentDatabasesForTest();
    const leftover = `${storePath}.migrated-run-1`;
    const directory = path.dirname(leftover);
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(leftover, "migrated state");

    const marked = (runId: string, extra: { databaseRestored?: true } = {}) =>
      verifyUpdateStateConsistency({
        env: process.env,
        formatCommand: (command) => command,
        // A live-writer mark beside it must not defer past the leftover.
        marks: [
          { runId: "run-0", mark: "active-mutation" },
          { runId, mark: "rollback-state-unverified", ...extra },
        ],
      });

    await expect(marked("run-1")).resolves.toMatchObject({
      status: "inconsistent",
      detail: expect.stringContaining(leftover),
    });
    // Another update's leftover, and one a completed rollback kept on purpose, say nothing
    // about this mark; only the live-writer deferral remains.
    for (const verdict of [
      await marked("run-2"),
      await marked("run-1", { databaseRestored: true }),
    ]) {
      expect(verdict).toMatchObject({ status: "unverifiable", finishable: true });
    }
  },
);

it.each([
  { registry: "unreadable", leftover: true },
  { registry: "unreadable", leftover: false },
  { registry: "readable", leftover: true },
  { registry: "readable", leftover: false },
] as const)(
  "keeps an unfinished migration and agent leftovers both in view (registry $registry, leftover $leftover)",
  async ({ registry, leftover }) => {
    const agentPath = openNoxilAgentDatabase({
      agentId: "external",
      path: state.path("external-store", "noxil-agent.sqlite"),
    }).path;
    closeNoxilAgentDatabasesForTest();
    setStateUserVersion(NOXIL_STATE_SCHEMA_VERSION - 1);
    if (leftover) {
      await fs.writeFile(`${agentPath}.migrated-run-1`, "migrated state");
    }
    if (registry === "unreadable") {
      vi.spyOn(registryListing, "readRegisteredAgentDatabases").mockImplementation(() => {
        throw new Error("registry locked");
      });
    }

    const verdict = await verifyUpdateStateConsistency({
      env: process.env,
      formatCommand: (command) => command,
      marks: [{ runId: "run-1", mark: "rollback-state-unverified" }],
    });

    if (registry === "unreadable") {
      // Never deferred to Doctor: leftovers that could not be looked for stay a reason to stop.
      expect(verdict).toMatchObject({ status: "unverifiable", leftoversUnchecked: true });
      expect(verdict).not.toHaveProperty("finishable");
      expect(verdict.detail).toContain("rollback leftovers beside agent databases are unchecked");
      expect(verdict.detail).toContain("migration did not finish");
    } else if (leftover) {
      expect(verdict).toMatchObject({ status: "inconsistent" });
      expect(verdict.detail).toContain(`${agentPath}.migrated-run-1`);
    } else {
      expect(verdict).toMatchObject({ status: "inconsistent", finishable: true });
    }
  },
);

it("reports an agent rollback leftover even when that agent database cannot be read", async () => {
  openNoxilStateDatabase();
  const agentPath = openNoxilAgentDatabase({
    agentId: "external",
    path: state.path("external-store", "noxil-agent.sqlite"),
  }).path;
  closeNoxilAgentDatabasesForTest();
  // An unreadable agent database alone is unverifiable, which a plain update continues past.
  await fs.writeFile(agentPath, "not a sqlite database".repeat(256));
  await fs.writeFile(`${agentPath}.migrated-run-1`, "migrated state");

  const verdict = await verifyUpdateStateConsistency({
    env: process.env,
    formatCommand: (command) => command,
    marks: [{ runId: "run-1", mark: "rollback-state-unverified" }],
  });

  expect(verdict).toMatchObject({
    status: "inconsistent",
    detail: expect.stringContaining(`${agentPath}.migrated-run-1`),
  });
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "treats a rollback leftover path it cannot inspect as unchecked, not absent",
  async () => {
    openNoxilStateDatabase();
    const agentPath = openNoxilAgentDatabase({
      agentId: "external",
      path: state.path("external-store", "noxil-agent.sqlite"),
    }).path;
    closeNoxilAgentDatabasesForTest();
    // An inaccessible mount: the leftover may be there, but nothing can look.
    await fs.chmod(path.dirname(agentPath), 0o000);
    try {
      const verdict = await verifyUpdateStateConsistency({
        env: process.env,
        formatCommand: (command) => command,
        marks: [{ runId: "run-1", mark: "rollback-state-unverified" }],
      });

      expect(verdict).toMatchObject({ status: "unverifiable", leftoversUnchecked: true });
      expect(verdict.detail).toContain(`${agentPath}.migrated-run-1 could not be inspected`);
    } finally {
      await fs.chmod(path.dirname(agentPath), 0o700);
    }
  },
);

it("does not defer an unfinished migration while another database cannot be read", async () => {
  const agentPath = openNoxilAgentDatabase({
    agentId: "external",
    path: state.path("external-store", "noxil-agent.sqlite"),
  }).path;
  closeNoxilAgentDatabasesForTest();
  openNoxilStateDatabase();
  setStateUserVersion(NOXIL_STATE_SCHEMA_VERSION - 1);
  await fs.writeFile(agentPath, "not a sqlite database".repeat(256));

  const verdict = await verify();

  expect(verdict).toMatchObject({ status: "unverifiable" });
  expect(verdict).not.toHaveProperty("finishable");
  expect(verdict.detail).toContain("could not be read");
  expect(verdict.detail).toContain("migration did not finish");
});

it("keeps a completed rollback's retained files out of the check after compaction", async () => {
  openNoxilStateDatabase();
  const run = createUpdateRun({ trigger: "cli" });
  for (const step of updateRunStepsFromResultStep({
    name: "database rollback",
    exitCode: 0,
    diagnostics: ["Restored pre-migration databases from /backup."],
  })) {
    recordUpdateRunStep(run.runId, step);
  }
  // A long update's later steps push the ordinary rollback step out of the bounded row.
  for (let index = 0; index < 140; index += 1) {
    recordUpdateRunStep(run.runId, { step: `later-${index}`, status: "completed" });
  }
  const compacted = getUpdateRun(run.runId)!;
  expect(compacted.steps.some(({ step }) => step === "database rollback")).toBe(false);
  await fs.writeFile(
    `${resolveNoxilStateSqlitePath(process.env)}.migrated-${run.runId}`,
    "kept for manual recovery",
  );

  const verdict = await verifyUpdateStateConsistency({
    env: process.env,
    formatCommand: (command) => command,
    marks: [describeRecordedDataAtRisk(compacted, "rollback-state-unverified")],
  });

  expect(verdict).toMatchObject({ status: "consistent" });
});

it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "reports an unlistable state directory as unverifiable, not as an interrupted restore",
  async () => {
    openNoxilStateDatabase();
    closeNoxilStateDatabaseForTest();
    const directory = path.dirname(resolveNoxilStateSqlitePath(process.env));
    // Files stay reachable by name; only listing for restore directories fails.
    await fs.chmod(directory, 0o300);
    try {
      const verdict = await verify();

      expect(verdict).toMatchObject({ status: "unverifiable" });
      expect(verdict.detail).not.toContain("restore did not finish");
    } finally {
      await fs.chmod(directory, 0o700);
    }
  },
);

it("reports unreadable state as unverifiable instead of consistent", async () => {
  const databasePath = resolveNoxilStateSqlitePath(process.env);
  await fs.mkdir(path.dirname(databasePath), { recursive: true });
  await fs.writeFile(databasePath, "not a sqlite database".repeat(256));

  const verdict = await verify();

  expect(verdict).toMatchObject({ status: "unverifiable" });
  expect(verdict.status !== "consistent" && verdict.nextAction).toContain(
    "`noxil update repair`",
  );
});
