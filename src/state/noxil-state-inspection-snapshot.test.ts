import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { withDatabaseEngineSelection } from "../infra/database-engine/context.js";
import { createSqliteFamilyEngines } from "../infra/database-engine/selection-fixture.test-support.js";
import {
  getActiveNoxilStateDatabaseReadSnapshotAsync,
  withExistingNoxilStateDatabaseArtifactPreservingReadOnlyAsync,
} from "./noxil-state-db-readonly.js";
import { closeNoxilStateDatabaseAsync, openNoxilStateDatabase } from "./noxil-state-db.js";
import { withArtifactPreservingStateSnapshot } from "./noxil-state-inspection-snapshot.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);
afterEach(async () => {
  await closeNoxilStateDatabaseAsync();
  vi.unstubAllEnvs();
});

it("shares one private image with SQLite readers and none with readers selected for PostgreSQL", async () => {
  const stateDir = tempDirs.make("noxil-state-inspection-snapshot-");
  vi.stubEnv("NOXIL_STATE_DIR", stateDir);
  vi.stubEnv("XDG_CACHE_HOME", path.join(stateDir, "cache"));
  const databasePath = openNoxilStateDatabase().path;
  await closeNoxilStateDatabaseAsync();

  const seen = await withArtifactPreservingStateSnapshot(new AbortController().signal, async () => {
    const first = await getActiveNoxilStateDatabaseReadSnapshotAsync();
    const again = await getActiveNoxilStateDatabaseReadSnapshotAsync();
    // Status opens this scope before the configured engine is selected for its ledger reads.
    const postgres = await withPostgresState(() =>
      getActiveNoxilStateDatabaseReadSnapshotAsync(),
    );
    const postgresRead = await withPostgresState(() => settle(readExisting()));
    return { first: first?.location, again: again?.location, postgres, postgresRead };
  });
  // Outside any inspection scope, the same PostgreSQL-selected read takes its normal path.
  const unscopedPostgresRead = await withPostgresState(() => settle(readExisting()));

  expect(seen.first).toBeDefined();
  expect(seen.first).not.toBe(databasePath);
  expect(seen.again).toBe(seen.first);
  expect(seen.postgres).toBeUndefined();
  expect(seen.postgresRead).toEqual(unscopedPostgresRead);
});

function withPostgresState<T>(operation: () => T): T {
  return withDatabaseEngineSelection(
    {
      effectiveEngines: createSqliteFamilyEngines({ state: "postgres" }),
      postgres: { connection: "postgres://fixture.invalid/state", schemaPrefix: "state" },
    },
    operation,
  );
}

function readExisting() {
  return withExistingNoxilStateDatabaseArtifactPreservingReadOnlyAsync(() => "read");
}

async function settle<T>(read: Promise<T>) {
  try {
    return { value: await read };
  } catch (error) {
    return { error: String(error) };
  }
}
