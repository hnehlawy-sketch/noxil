import type { DatabaseSync } from "node:sqlite";
import type { SqliteIntegrityOperation } from "../infra/sqlite-integrity.js";
import { readSqliteUserVersion } from "../infra/sqlite-user-version.js";
import { configureSqlitePreSchemaPragmas } from "../infra/sqlite-wal.js";
import { normalizeAgentId } from "../routing/session-key.js";
import {
  AGENT_MEDIA_SCHEMA_VERSION,
  type NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import * as maintenanceAuthority from "./noxil-agent-db-lease.js";
import { agentDatabaseIntegrityBeforeMutationSteps } from "./noxil-agent-db-schema-admission.js";
import {
  assertExistingAgentSchemaOwner,
  readExistingAgentSchemaMeta,
} from "./noxil-agent-db-schema-helpers.js";
import { ensureNoxilAgentSchema } from "./noxil-agent-db-schema.js";
import { assertSupportedAgentMigrationSchemas } from "./noxil-agent-db-session-migrations.js";
import { resolveNoxilAgentSqlitePath } from "./noxil-agent-db.paths.js";
import { NOXIL_SQLITE_BUSY_TIMEOUT_MS } from "./noxil-state-db-contract.js";

/** Upgrade older owned databases to the structural schema required by the media cutover. */
export function* migrateNoxilAgentDatabaseToMediaPrerequisiteSchemaSteps(
  db: DatabaseSync,
  options: NoxilAgentDatabaseOptions & { integrityCheck?: "quick" | "full" },
): SqliteIntegrityOperation<void> {
  const targetVersion = AGENT_MEDIA_SCHEMA_VERSION - 1;
  const userVersion = readSqliteUserVersion(db);
  if (userVersion > targetVersion) {
    return;
  }
  const agentId = normalizeAgentId(options.agentId);
  const pathname = resolveNoxilAgentSqlitePath({ ...options, agentId });
  assertExistingAgentSchemaOwner(readExistingAgentSchemaMeta(db), agentId, pathname);
  assertSupportedAgentMigrationSchemas(db, pathname, userVersion);
  if (db.location()) {
    maintenanceAuthority.invalidateNoxilAgentDatabaseIntegrityBeforeMutation(pathname);
  }
  yield* agentDatabaseIntegrityBeforeMutationSteps(db, agentId, pathname, {
    integrityCheck: options.integrityCheck,
  });
  configureSqlitePreSchemaPragmas(db, {
    busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS,
  });
  ensureNoxilAgentSchema(
    db,
    agentId,
    pathname,
    targetVersion,
    undefined,
    undefined,
    false,
    options.integrityCheck,
  );
}
