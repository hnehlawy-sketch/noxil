import { afterEach, expect, it } from "vitest";
import { trackSqliteStatementExecutions } from "../../test/helpers/sqlite-statement-execution-counter.js";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { runSqliteReadOperationSync } from "../infra/sqlite-schema-facts.js";
import { requireNativeSqliteDatabase } from "../test-utils/native-sqlite.js";
import { NOXIL_STATE_SCHEMA_VERSION } from "./noxil-state-db-contract.js";
import {
  closeNoxilStateDatabaseForTest,
  openNoxilStateDatabase,
} from "./noxil-state-db.js";
import { inspectStateDatabaseSchema } from "./noxil-state-schema-preflight.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);
afterEach(() => {
  closeNoxilStateDatabaseForTest();
});

it("reuses admitted headers while observing writes and retaining explicit verification", () => {
  const env = { NOXIL_STATE_DIR: tempDirs.make("state-header-admission-") };
  const state = openNoxilStateDatabase({ env });
  const database = requireNativeSqliteDatabase(state.db);
  const inspect = (verifyCurrentSchemaShape = false) =>
    runSqliteReadOperationSync(database, () =>
      inspectStateDatabaseSchema(database, {
        pathname: state.path,
        supportedVersion: NOXIL_STATE_SCHEMA_VERSION,
        scope: "state",
        purpose: verifyCurrentSchemaShape ? "maintenance" : "runtime",
        verifyCurrentSchemaShape,
      }),
    ).schemas;
  const probes = trackSqliteStatementExecutions(database, ["header"], (sql) =>
    /^PRAGMA\s+user_version\s*;?$/iu.test(sql.trim()) ? "header" : null,
  );
  try {
    expect(inspect()).toEqual({ incompatible: [], indeterminate: [] });
    expect(probes.counts.header).toBe(0);
    expect(inspect(true)).toEqual({ incompatible: [], indeterminate: [] });
    expect(probes.counts.header).toBe(1);

    database.exec(`PRAGMA user_version = ${NOXIL_STATE_SCHEMA_VERSION + 1};`);
    expect(inspect()).toMatchObject({
      incompatible: [
        { kind: "state", path: state.path, foundVersion: NOXIL_STATE_SCHEMA_VERSION + 1 },
      ],
      indeterminate: [],
    });
    database.exec(
      `PRAGMA user_version = ${NOXIL_STATE_SCHEMA_VERSION}; DROP TABLE schema_meta;`,
    );
    expect(inspect(true)).toMatchObject({
      incompatible: [],
      indeterminate: [{ kind: "state", path: state.path }],
    });
  } finally {
    probes.restore();
  }
});
