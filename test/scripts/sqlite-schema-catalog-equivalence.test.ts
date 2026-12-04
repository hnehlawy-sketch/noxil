import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { buildMemoryStorageSchema } from "../../packages/memory-host-sdk/src/host/memory-schema-base.js";
import { readSqliteSchemaCatalog as readNativeCatalog } from "../../scripts/lib/sqlite-schema-catalog.mts";
import { listSqliteSchemaInputs } from "../../scripts/lib/sqlite-schema-inputs.mts";
import { DAEMON_RUNTIME_PIN_SCHEMA_SQL } from "../../src/daemon/runtime-pin-schema.js";
import {
  collectSqliteSchemaIssues,
  createSqliteTableContractReader,
} from "../../src/infra/sqlite-schema-contract.js";
import { fingerprintSqliteSchemaCatalog } from "../../src/infra/sqlite-schema-fingerprint.js";
import { extractSqliteTableSchema } from "../../src/infra/sqlite-schema-sql.js";
import { NOXIL_AGENT_SCHEMA_VERSION } from "../../src/state/noxil-agent-db-contract.js";
import { getNoxilAgentMigrationSchema } from "../../src/state/noxil-agent-schema-history.js";
import { NOXIL_AGENT_SCHEMA_SQL } from "../../src/state/noxil-agent-schema.js";
import { withLegacyWorkspaceBootstrapDeferred } from "../../src/state/noxil-state-db-schema-v40-lazy-additions.js";
import { withLegacyWorkerProvisionSource } from "../../src/state/noxil-state-db-schema-v40-worker-provision-source.js";
import {
  getNoxilStateRuntimeSchema,
  getNoxilStatePredecessorSchema,
} from "../../src/state/noxil-state-schema-runtime.js";
import { NOXIL_STATE_SCHEMA_SQL } from "../../src/state/noxil-state-schema.js";
import {
  readGeneratedSqliteCatalog,
  readGeneratedSqliteFingerprint,
} from "../../src/state/postgres-schema.generated/sqlite-catalogs.js";
import {
  readSqliteStateCatalog,
  readSqliteStateFingerprint,
} from "../../src/state/postgres-schema.generated/sqlite-state-catalogs.js";

const inputs = listSqliteSchemaInputs();
const distinctInputs = [...new Map(inputs.map((input) => [input.sql, input])).values()];
function createDatabase(allowExtension = false) {
  const database = new DatabaseSync(":memory:", { allowExtension });
  onTestFinished(() => database.close());
  return database;
}

describe("generated SQLite schema catalogs", () => {
  it.each(distinctInputs)(
    "matches native catalog facts and admission for $id",
    async ({ sql, prepare }) => {
      const database = createDatabase(true);
      await prepare?.(database);
      database.exec(sql);
      const generated = readGeneratedSqliteCatalog(sql);
      const fingerprint = readGeneratedSqliteFingerprint(sql);
      // Native per-object PRAGMAs are independent of the batched runtime reader.
      const nativeCatalog = readNativeCatalog(database);
      expect(generated).toEqual(nativeCatalog);
      expect(
        createSqliteTableContractReader(database).readCatalog(
          nativeCatalog.views.map((view) => view.name),
          nativeCatalog.tables.map((table) => table.name),
        ),
      ).toEqual(generated);
      expect(fingerprintSqliteSchemaCatalog(nativeCatalog)).toBe(fingerprint?.fingerprint);
      expect(collectSqliteSchemaIssues(database, sql)).toEqual([]);
    },
  );

  it("covers expected definitions for fresh stores and every supported upgrade start", () => {
    const registeredSql = new Set(inputs.map(({ sql }) => sql));
    const expected = [
      NOXIL_STATE_SCHEMA_SQL,
      NOXIL_AGENT_SCHEMA_SQL,
      DAEMON_RUNTIME_PIN_SCHEMA_SQL,
    ];
    // Include pre-v8 non-session stores as well as released session layouts.
    for (let version = 1; version <= NOXIL_AGENT_SCHEMA_VERSION; version += 1) {
      expected.push(getNoxilAgentMigrationSchema(version));
    }
    // Runtime projections depend on these flags, not individual migration versions.
    for (const includeVersionLazyAdditiveTables of [false, true]) {
      for (const includeAgentDeletionJournal of [false, true]) {
        expected.push(
          getNoxilStateRuntimeSchema({
            includeVersionLazyAdditiveTables,
            includeAgentDeletionJournal,
          }),
        );
      }
    }

    for (const sql of expected) {
      expect(registeredSql.has(sql)).toBe(true);
      expect(readGeneratedSqliteFingerprint(sql)).toBeDefined();
    }
  });

  it.each([
    ["full", "500f617899e3582c38f5065fa816a24f27b0d0957f6d11c5ecdbfe90653a957e"],
    ["runtime 0/0", "64f525b1b14fa01bb188d51f6336a1ac989874815dd0260f775e02581f97a27e"],
    ["runtime 0/1", "3b7c2a29064797ef742897bd50f7c68822371347f3f0ab126664933c5cf0b998"],
    ["runtime 1/0", "017028921195c7368239e84e6b19242f24f1290d5c3b97716daa23f613d43130"],
    ["runtime 1/1", "897f12b33cff84a4663c3b77166c9fbfa9102bfc47915e4350754f073b2c65e3"],
  ])("serves the pre-Workshop-activity %s catalog after a build swap", (_layout, hash) => {
    // An installed reader supplies the hash of its original SQL to the replacement assets.
    expect(readSqliteStateFingerprint(hash)).toBeDefined();
    expect(readSqliteStateCatalog(hash)).toBeDefined();
  });

  it("keeps predecessor schemas free of objects introduced after their version", () => {
    // A state schema edit without a matching predecessor transform retires every
    // derived hash, stranding real databases on the previous layout.
    const predecessor41 = getNoxilStatePredecessorSchema(41);
    expect(createHash("sha256").update(predecessor41).digest("hex")).toBe(
      "ee9fbbc8d67ff88b24da356284b32d70597339c50f65ff2417c70c7dbf10a6fa",
    );
    expect(readGeneratedSqliteCatalog(predecessor41)).toBeDefined();
    const predecessor40 = getNoxilStatePredecessorSchema(40);
    expect(predecessor40).not.toContain("requested_by_profile_id");
    expect(createHash("sha256").update(predecessor40).digest("hex")).toBe(
      "bcaae923d113c63f153bcff66a049eb64d80997ff6720e44525b8ea68ee647c9",
    );
    expect(readGeneratedSqliteCatalog(predecessor40)).toBeDefined();
    const predecessor39 = getNoxilStatePredecessorSchema(39);
    expect(predecessor39).not.toContain(
      "CREATE TABLE IF NOT EXISTS device_pairing_browser_requests",
    );
    expect(predecessor39).not.toContain("bootstrap_deferred");
    expect(readGeneratedSqliteFingerprint(predecessor39)).toBeDefined();
    expect(readGeneratedSqliteCatalog(predecessor39)).toBeDefined();
  });

  it.each([
    [false, false, "3e5371a827759335323c7ccaaa50255e297e1fc88b9763194a059d425a37a914"],
    [false, true, "6ffce6d208586927c76cd637fbfda30a1e23032cb9d0217eaaaffb549abec4c9"],
    [true, false, "fb97a02a9592a90a5f8f47c68d595aed4267119c8968366a53ee696915cba6f9"],
    [true, true, "ef06b9b777e39a4a4b4a986a2b1c46a427c48e6a1136fd7a024ffda02197f686"],
  ] as const)("retains the pre-browser-request runtime projection %s/%s", (lazy, journal, hash) => {
    const options = {
      includeVersionLazyAdditiveTables: lazy,
      includeAgentDeletionJournal: journal,
    };
    const current = getNoxilStateRuntimeSchema(options);
    const historical = getNoxilStateRuntimeSchema(
      options,
      getNoxilStatePredecessorSchema(39),
    );
    expect(createHash("sha256").update(historical).digest("hex")).toBe(hash);
    expect(readGeneratedSqliteCatalog(historical)).toBeDefined();
    expect(getNoxilStateRuntimeSchema(options)).toBe(current);
  });

  it.each([
    [undefined, "a423afd6db3dc6689ae77df7b4b40b344a3431ecb38f96bd412f40d29eb12ef9"],
    [[false, false], "b1381699703fdfc3437d80e376cf069d79d226ac0101f049da497a661fe9ae5f"],
    [[false, true], "a117158ddfaefd2141aef01b5972972e3fed5fed0f06a83a97d66e5de05b0065"],
    [[true, false], "28b0f8401b8f521f91c9489ae5406b914d1a6f8ae0db1a5d16c95ce143b46140"],
    [[true, true], "7d8563df5cb25a95a47a695fb57ed12563f679370ab81d61e4a1565345f7e91e"],
  ] as const)(
    "keeps the pre-provision-source catalog readable after a build swap (%s)",
    (flags, hash) => {
      const predecessor = withLegacyWorkerProvisionSource(getNoxilStatePredecessorSchema(40));
      const historical = flags
        ? getNoxilStateRuntimeSchema(
            { includeVersionLazyAdditiveTables: flags[0], includeAgentDeletionJournal: flags[1] },
            predecessor,
          )
        : predecessor;
      // These are the actual source hashes embedded in the immediately preceding build.
      expect(createHash("sha256").update(historical).digest("hex")).toBe(hash);
      expect(readGeneratedSqliteCatalog(historical)).toBeDefined();
      expect(readGeneratedSqliteFingerprint(historical)).toBeDefined();
    },
  );

  it("retains the runtime between browser pairing and deferred bootstrap", () => {
    const options = { includeVersionLazyAdditiveTables: true, includeAgentDeletionJournal: true };
    const current = getNoxilStateRuntimeSchema(options);
    const historical = getNoxilStateRuntimeSchema(
      options,
      withLegacyWorkspaceBootstrapDeferred(
        withLegacyWorkerProvisionSource(getNoxilStatePredecessorSchema(40)),
      ),
    );
    expect(createHash("sha256").update(historical).digest("hex")).toBe(
      "d5445c9cbbbd73390b35674c657fd542807b6c8f5fa146c5655830d5b01eb17e",
    );
    expect(historical).toContain("CREATE TABLE IF NOT EXISTS device_pairing_browser_requests");
    expect(readGeneratedSqliteCatalog(historical)).toBeDefined();
    expect(getNoxilStateRuntimeSchema(options)).toBe(current);
  });

  it.each([
    ["DEFAULT", "DEFAULT 'memory'", "DEFAULT 'sessions'", "column-definition-drift"],
    ["CHECK", "BETWEEN 1 AND 10", "BETWEEN 1 AND 9", "column-definition-drift"],
    ["unique key", "id TEXT NOT NULL UNIQUE", "id TEXT NOT NULL", "column-definition-drift"],
    ["index terms", "(path, source)", "(source, path)", "missing-or-drifted-index"],
  ])("rejects memory %s drift using the generated fragment", (_name, from, to, code) => {
    const schemaSql = buildMemoryStorageSchema({
      table: "memory_index_chunks",
      chunks: true,
      legacy: false,
      strict: true,
      inlineRecallColumns: ["importance"],
    });
    const database = createDatabase();
    database.exec(schemaSql.replace(from, to));
    expect(collectSqliteSchemaIssues(database, schemaSql)).toContainEqual(
      expect.objectContaining({ code }),
    );
  });

  it("keeps unrelated objects out of fragment fingerprints without hiding foreign uniqueness", () => {
    const sql = extractSqliteTableSchema(NOXIL_STATE_SCHEMA_SQL, "schema_meta");
    const fingerprint = readGeneratedSqliteFingerprint(sql);
    const database = createDatabase();
    database.exec(sql);
    database.exec(`
        CREATE TABLE unrelated (id INTEGER PRIMARY KEY);
        CREATE VIEW unrelated_view AS SELECT id FROM unrelated;
        CREATE INDEX unrelated_lookup ON unrelated(id);
        CREATE INDEX metadata_lookup ON schema_meta(role);
      `);
    expect(fingerprintSqliteSchemaCatalog(readNativeCatalog(database), fingerprint)).toBe(
      fingerprint?.fingerprint,
    );
    expect(collectSqliteSchemaIssues(database, sql)).toEqual([]);

    database.exec("CREATE UNIQUE INDEX foreign_uniqueness ON schema_meta(role)");
    expect(fingerprintSqliteSchemaCatalog(readNativeCatalog(database), fingerprint)).not.toBe(
      fingerprint?.fingerprint,
    );
    expect(collectSqliteSchemaIssues(database, sql)).toContainEqual(
      expect.objectContaining({
        code: "unexpected-unique-index",
        objectName: "foreign_uniqueness",
      }),
    );
  });

  it.each`
    name                         | from                                               | to                                                 | code                            | objectName
    ${"DEFAULT value"}           | ${"snapshot_revision INTEGER NOT NULL DEFAULT 0"}  | ${"snapshot_revision INTEGER NOT NULL DEFAULT 1"}  | ${"column-definition-drift"}    | ${"session_nodes.snapshot_revision"}
    ${"CHECK expression"}        | ${"CHECK (entry_valid IN (-1, 0, 1))"}             | ${"CHECK (entry_valid IN (0, 1))"}                 | ${"column-definition-drift"}    | ${"session_nodes.entry_valid"}
    ${"partial-index predicate"} | ${"WHERE label IS NOT NULL;"}                      | ${"WHERE label IS NULL;"}                          | ${"missing-or-drifted-index"}   | ${"idx_agent_session_nodes_label"}
    ${"trigger body"}            | ${"SET snapshot_revision = snapshot_revision + 1"} | ${"SET snapshot_revision = snapshot_revision + 2"} | ${"missing-or-drifted-trigger"} | ${"session_entry_snapshots_after_insert"}
  `(
    "rejects $name drift through generated admission",
    ({
      from,
      to,
      code,
      objectName,
    }: {
      from: string;
      to: string;
      code: string;
      objectName: string;
    }) => {
      const database = createDatabase();
      const driftedSql = NOXIL_AGENT_SCHEMA_SQL.replace(from, to);
      expect(driftedSql).not.toBe(NOXIL_AGENT_SCHEMA_SQL);
      database.exec(driftedSql);
      expect(fingerprintSqliteSchemaCatalog(readNativeCatalog(database))).not.toBe(
        readGeneratedSqliteFingerprint(NOXIL_AGENT_SCHEMA_SQL)?.fingerprint,
      );
      expect(collectSqliteSchemaIssues(database, NOXIL_AGENT_SCHEMA_SQL)).toContainEqual(
        expect.objectContaining({ code, objectName }),
      );
    },
  );
});
