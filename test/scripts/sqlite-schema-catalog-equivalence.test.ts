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
    ["full", "4a55612936d3b19c64de584e80f88d45688e282ea5b56c6c096fd28d4c2a479a"],
    ["runtime 0/0", "9ec82c297506a8d91f5e757c3e16bc35fba7b3dd066c236bf6ec2770bb8dd5a5"],
    ["runtime 0/1", "33f6dd6a8df645437c662fac0a2e1a0c89dd5dba0ecf383e7a9e3967209a6d25"],
    ["runtime 1/0", "184a37a1a3f1d19e0e63e57cfb4ca0f3e5fbba52e5192af7f420b50e83d312b0"],
    ["runtime 1/1", "86cb58480979234c8566cde4af35a1ffbd9cfc76a599282b7a321ee6359935d5"],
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
      "938f2f2ac43719e1aa80c8c81e6b84b75e32f095262d35b2822c7306dfa4e545",
    );
    expect(readGeneratedSqliteCatalog(predecessor41)).toBeDefined();
    const predecessor40 = getNoxilStatePredecessorSchema(40);
    expect(predecessor40).not.toContain("requested_by_profile_id");
    expect(createHash("sha256").update(predecessor40).digest("hex")).toBe(
      "f93627231c9290077cf81af569a4722e41c10897199af221e6e570e1859b2264",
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
    [false, false, "5f7f3380caf03c8a77ac85f52df35df5eec903106d072ce92cfaa65e8da1bff0"],
    [false, true, "b25fef44bbe7b2bddc87fc647c3ff1f00c29d92ef6404b4ec9b4ebab935e26af"],
    [true, false, "26481b77afe4f013cdfeaa866b8428c89185309534ea6ec1813c110585e80f23"],
    [true, true, "31fc05a425798e50a8a6e3fe99689296d24515451c775aa975408a022fb79763"],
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
    [undefined, "b17cfccb9e23d89f950ca45e86fa1fcc5bc0536fbc0e96d92966bc853a9469e0"],
    [[false, false], "de8aa01cfc1cab9937899960fcdc023da90f5e80a53c01cbbd17db22c5fbfafa"],
    [[false, true], "386d618d3d227d85f34fa104c6a63626c0c53778ddd5853b5892a9a8bb294cff"],
    [[true, false], "060d1ef855ba3085d48243c19f568bcb6aa1ac77d1775b5acce1866255a450b1"],
    [[true, true], "62f0c310fb7cbe7c043d216c6dad9d5bb511f12eff264b935cd6ad5cabe386ea"],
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
      "cdbe65ff2584bd6d99293dcb0346a51e330961043f6ccdc345a37379161affba",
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
