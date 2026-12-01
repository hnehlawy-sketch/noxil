import { normalizeAgentId } from "@noxil/normalization-core/agent-id";
import { getPostgresPhysicalFacts } from "../infra/database-engine/physical-facts.js";
import { isPostgresSqlConnection, type EngineConnection } from "../infra/sql-connection.js";
import { getAdmittedSqliteSchemaFacts } from "../infra/sqlite-schema-facts.js";
import { SqliteSchemaMismatchError } from "../infra/sqlite-schema-issues.js";
import {
  createNewerSqliteSchemaVersionError,
  readSqliteUserVersion,
  readSqliteWriterAppVersion,
} from "../infra/sqlite-user-version.js";
import { StartupMaintenanceRequiredError } from "../infra/startup-maintenance-required.js";
import {
  AGENT_MEDIA_SCHEMA_VERSION,
  NOXIL_AGENT_SCHEMA_VERSION,
} from "./noxil-agent-db-contract.js";
import {
  readExistingAgentSchemaMeta,
  type ExistingAgentSchemaMeta,
} from "./noxil-agent-db-metadata.js";
import { NoxilAgentDatabaseMediaMigrationRequiredError } from "./noxil-agent-db-migration-required.js";

export { readExistingAgentSchemaMeta } from "./noxil-agent-db-metadata.js";

export function readAgentDatabaseSchemaVersion(db: EngineConnection): number {
  if (isPostgresSqlConnection(db)) {
    const facts = getPostgresPhysicalFacts(db);
    if (!facts) {
      throw new Error("Agent database has no PostgreSQL schema admission");
    }
    return facts.version;
  }
  return getAdmittedSqliteSchemaFacts(db)?.userVersion ?? readSqliteUserVersion(db);
}

export function assertSupportedAgentSchemaVersion(
  db: EngineConnection,
  pathname: string,
  userVersion = readAgentDatabaseSchemaVersion(db),
): number {
  // Writers stamp header and metadata atomically, with min_reader <= writer version.
  // A supported header needs no floor read; canonical admission still validates metadata.
  if (userVersion <= NOXIL_AGENT_SCHEMA_VERSION) {
    return userVersion;
  }
  let minReader = userVersion;
  try {
    const metadata = readExistingAgentSchemaMeta(db);
    minReader =
      (isPostgresSqlConnection(db) ? getPostgresPhysicalFacts(db)?.minReader : undefined) ??
      metadata?.minReader ??
      Math.max(metadata?.schemaVersion ?? 0, userVersion);
  } catch {
    // A newer unreadable catalog cannot prove a lower reader floor.
  }
  if (minReader > NOXIL_AGENT_SCHEMA_VERSION) {
    const error = createNewerSqliteSchemaVersionError(
      "Noxil agent database",
      pathname,
      userVersion,
      NOXIL_AGENT_SCHEMA_VERSION,
      readSqliteWriterAppVersion(db),
    );
    error.message += ` Minimum reader schema version is ${minReader}; this build supports ${NOXIL_AGENT_SCHEMA_VERSION}.`;
    throw error;
  }
  return userVersion;
}

export function hasAgentDatabaseApplicationSchema(db: EngineConnection): boolean {
  if (isPostgresSqlConnection(db)) {
    return Boolean(getPostgresPhysicalFacts(db)?.catalog.some((fact) => fact.kind === "table"));
  }
  const schema = getAdmittedSqliteSchemaFacts(db);
  if (schema) {
    for (const names of [schema.tables, schema.views, schema.indexes, schema.triggers.keys()]) {
      for (const name of names) {
        if (!name.startsWith("sqlite_")) {
          return true;
        }
      }
    }
    return false;
  }
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' LIMIT 1").get(),
  );
}

/** Persistence gates consume the catalog published by admission or schema maintenance. */
export function assertCanonicalAgentPersistenceVersion(
  db: EngineConnection,
  pathname: string,
  userVersion = readAgentDatabaseSchemaVersion(db),
): void {
  if (getAdmittedSqliteSchemaFacts(db)?.tables.has("noxil_engine_anchor")) {
    throw new Error(
      "This agent store lives in PostgreSQL; set database.engine to postgres and configure database.postgres.connection.",
    );
  }
  assertSupportedAgentSchemaVersion(db, pathname, userVersion);
  const metadata = readExistingAgentSchemaMeta(db);
  if (metadata && metadata.schemaVersion !== userVersion) {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} metadata schema version ${metadata.schemaVersion ?? "invalid"} does not match user version ${userVersion}. Run noxil doctor --fix before using it.`,
    );
  }
  const isNewUnownedDatabase = userVersion === 0 && !hasAgentDatabaseApplicationSchema(db);
  if (userVersion < AGENT_MEDIA_SCHEMA_VERSION && !isNewUnownedDatabase) {
    throw new NoxilAgentDatabaseMediaMigrationRequiredError(pathname, userVersion);
  }
  if (userVersion < NOXIL_AGENT_SCHEMA_VERSION && !isNewUnownedDatabase) {
    throw new StartupMaintenanceRequiredError(
      "state-migrations",
      `Noxil agent database ${pathname} uses schema version ${userVersion}; stop active agents and run noxil doctor --fix to upgrade it to schema version ${NOXIL_AGENT_SCHEMA_VERSION} before using it.`,
    );
  }
}

export function assertExistingAgentSchemaOwner(
  existing: ExistingAgentSchemaMeta | null,
  agentId: string,
  pathname: string,
): void {
  if (!existing) {
    return;
  }
  // Agent DB files are not interchangeable; opening another role/id would corrupt ownership.
  if (existing.role !== "agent") {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} has schema role ${existing.role ?? "unknown"}; expected agent. Run noxil doctor --fix to inspect and repair its ownership.`,
    );
  }
  if (!existing.agentId) {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} has no agent owner. Run noxil doctor --fix to inspect and repair its ownership.`,
    );
  }
  if (normalizeAgentId(existing.agentId) !== agentId) {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} belongs to agent ${existing.agentId}; requested agent ${agentId}.`,
    );
  }
}

export function assertCurrentAgentSchemaMetadata(
  metadata: ExistingAgentSchemaMeta | null,
  agentId: string,
  pathname: string,
  expectedVersion = NOXIL_AGENT_SCHEMA_VERSION,
): void {
  if (!metadata) {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} has no schema ownership metadata. Run noxil doctor --fix to inspect and repair its ownership.`,
    );
  }
  assertExistingAgentSchemaOwner(metadata, agentId, pathname);
  if (
    metadata.schemaVersion === null ||
    metadata.schemaVersion < expectedVersion ||
    (metadata.minReader ?? metadata.schemaVersion) > expectedVersion
  ) {
    throw new SqliteSchemaMismatchError(
      `Noxil agent database ${pathname} metadata schema version ${metadata.schemaVersion ?? "invalid"} does not match ${expectedVersion}; run noxil doctor --fix before using it.`,
    );
  }
}
