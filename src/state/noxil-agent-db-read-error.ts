import { isPostgresSqlConnection, type EngineConnection } from "../infra/sql-connection.js";
import { sqlitePrimaryResultCode } from "../infra/sqlite-error-diagnostics.js";
import { collectSqliteSchemaIssues } from "../infra/sqlite-schema-contract.js";
import { resolveGlobalSingleton } from "../shared/global-singleton.js";
import { AGENT_SCHEMA_COMPATIBILITY } from "./noxil-agent-db-schema-compatibility.js";
import { NOXIL_AGENT_SCHEMA_SQL } from "./noxil-agent-schema.js";
import { SessionMetadataUnavailableError } from "./session-metadata-unavailable-error.js";

const settledReadOpenFailures = resolveGlobalSingleton(
  Symbol.for("noxil.agentDatabaseSettledReadOpenFailures"),
  () => new WeakSet<object>(),
);

/** Only the native open owner can classify an unreadable store after successful cleanup. */
export function recordNoxilAgentDatabaseReadOpenFailure(error: unknown): void {
  if (error !== null && typeof error === "object" && sqlitePrimaryResultCode(error) !== undefined) {
    settledReadOpenFailures.add(error);
  }
}

export function isNoxilAgentDatabaseReadOpenFailure(error: unknown): boolean {
  return error !== null && typeof error === "object" && settledReadOpenFailures.has(error);
}

/** Record schema-owner facts after a failed query or admission, never infer them from error prose. */
export function classifyNoxilAgentDatabaseReadError(
  db: EngineConnection,
  error: unknown,
): unknown {
  if (isPostgresSqlConnection(db)) {
    return error;
  }
  try {
    const missingTables = collectSqliteSchemaIssues(
      db,
      NOXIL_AGENT_SCHEMA_SQL,
      AGENT_SCHEMA_COMPATIBILITY,
    )
      .filter((issue) => issue.code === "missing-table")
      .map((issue) => issue.objectName);
    return missingTables.length > 0
      ? new SessionMetadataUnavailableError("table-missing", { cause: error }, missingTables)
      : error;
  } catch {
    return error;
  }
}
