import { statSync } from "node:fs";
import path from "node:path";
import { executeSqliteQuerySync, getNodeSqliteKysely } from "../infra/kysely-sync.js";
import { resolveIdentityPathViaExistingAncestorSync } from "../infra/path-existence.js";
import type { EngineConnection } from "../infra/sql-connection.js";
import { stageSqliteTransactionState } from "../infra/sqlite-post-commit.js";
import {
  assertAgentDeletionPathFence,
  prepareAgentDeletionPathFence,
} from "./agent-deletion-journal.js";
import {
  NOXIL_AGENT_SCHEMA_VERSION,
  type NoxilAgentDatabaseRegistrationObserver,
} from "./noxil-agent-db-contract.js";
import {
  emitNoxilAgentDatabaseRegistryChange,
  recordNoxilAgentDatabaseRegistryMutation,
} from "./noxil-agent-db-registry-listing.js";
import {
  adoptNoxilAgentDatabaseSchema,
  invalidateNoxilAgentDatabaseValidation,
  invalidateNoxilAgentDatabaseValidationsForAgent,
  setNoxilAgentDatabaseValidation,
} from "./noxil-agent-db-validation-cache.js";
import {
  isPersistentNoxilAgentDatabasePath,
  isSameNoxilAgentDatabasePath,
} from "./noxil-agent-db.paths.js";
import { requireNoxilStateDatabaseIdentity } from "./noxil-state-db-cache.js";
import type { NoxilStateDatabase } from "./noxil-state-db-contract.js";
import type { DB as NoxilStateKyselyDatabase } from "./noxil-state-db.generated.js";
import { runNoxilStateWriteTransaction } from "./noxil-state-db.js";
import {
  resolveNoxilAgentDatabaseStoredPath,
  resolveNoxilRegisteredAgentDatabasePath,
} from "./noxil-state-db.paths.js";

export {
  inspectNoxilRegisteredAgentDatabases,
  listNoxilRegisteredAgentDatabases,
  readNoxilAgentDatabaseRegistryToken,
} from "./noxil-agent-db-registry-listing.js";

type NoxilAgentRegistryDatabase = Pick<NoxilStateKyselyDatabase, "agent_databases">;

function resolveRegisteredAgentDatabaseStoredPath(
  database: NoxilStateDatabase,
  params: { agentId: string; path: string },
): string {
  const storedPath = resolveNoxilAgentDatabaseStoredPath(database.path, params.path);
  if (params.path !== resolveIdentityPathViaExistingAncestorSync(params.path)) {
    return storedPath;
  }
  const db = getNodeSqliteKysely<NoxilAgentRegistryDatabase>(database.db);
  const { rows } = executeSqliteQuerySync(
    database.db,
    db.selectFrom("agent_databases").select("path").where("agent_id", "=", params.agentId),
  );
  // A canonical native open must update the existing configured locator, including external aliases.
  return rows.some((row) => row.path === storedPath)
    ? storedPath
    : (rows.find((row) =>
        isSameNoxilAgentDatabasePath(
          resolveNoxilRegisteredAgentDatabasePath(database.path, row.path),
          params.path,
        ),
      )?.path ?? storedPath);
}

export function registerNoxilAgentDatabase(
  params: {
    agentId: string;
    path: string;
    env?: NodeJS.ProcessEnv;
    schemaVersion?: number;
    /** Supplied only by the opener after integrity and canonical schema admission. */
    admittedDb?: EngineConnection;
  },
  observer?: NoxilAgentDatabaseRegistrationObserver,
): void {
  if (!isPersistentNoxilAgentDatabasePath(params.path, params.env)) {
    if (params.admittedDb) {
      setNoxilAgentDatabaseValidation({ ...params, db: params.admittedDb });
    }
    return;
  }
  const deletionFence = prepareAgentDeletionPathFence(
    { agentId: params.agentId, path: params.path },
    { env: params.env },
  );
  let sizeBytes: number | null = null;
  try {
    sizeBytes = statSync(params.path).size;
  } catch {
    sizeBytes = null;
  }
  const lastSeenAt = Date.now();
  observer?.starting?.();
  runNoxilStateWriteTransaction(
    (database) => {
      assertAgentDeletionPathFence(database, deletionFence);
      const storedPath = resolveRegisteredAgentDatabaseStoredPath(database, params);
      const db = getNodeSqliteKysely<NoxilAgentRegistryDatabase>(database.db);
      executeSqliteQuerySync(
        database.db,
        db
          .insertInto("agent_databases")
          .values({
            agent_id: params.agentId,
            path: storedPath,
            schema_version: params.schemaVersion ?? NOXIL_AGENT_SCHEMA_VERSION,
            last_seen_at: lastSeenAt,
            size_bytes: sizeBytes,
          })
          .onConflict((conflict) =>
            conflict.columns(["agent_id", "path"]).doUpdateSet({
              schema_version: params.schemaVersion ?? NOXIL_AGENT_SCHEMA_VERSION,
              last_seen_at: lastSeenAt,
              size_bytes: sizeBytes,
            }),
          ),
      );
      recordNoxilAgentDatabaseRegistryMutation(database, "upsert", [params]);
      const onCommitted = observer?.committed;
      if (onCommitted) {
        const receipt = Object.freeze({
          agentId: params.agentId,
          agentPath: params.path,
          stateDatabasePath: database.path,
          stateDatabaseIdentity: requireNoxilStateDatabaseIdentity(database).key,
        });
        // Record the native fact before fallible observers; the recorder never performs work.
        if (
          !stageSqliteTransactionState(database.db, {
            stage() {},
            rollback() {},
            commit: () => onCommitted(receipt),
          })
        ) {
          throw new Error(
            "Agent registration requires its canonical transaction publication scope",
          );
        }
      }
      emitNoxilAgentDatabaseRegistryChange(params.agentId, database.db);
    },
    { env: params.env, initializationAgentPaths: [params.path] },
  );
  if (params.admittedDb) {
    const database = { ...params, db: params.admittedDb };
    if (!adoptNoxilAgentDatabaseSchema(database)) {
      setNoxilAgentDatabaseValidation(database);
    }
  } else {
    invalidateNoxilAgentDatabaseValidation(
      params.path,
      "registration without an admitted connection",
    );
  }
}

export function unregisterNoxilAgentDatabase(params: {
  agentId: string;
  path: string;
  env?: NodeJS.ProcessEnv;
}): void {
  runNoxilStateWriteTransaction(
    (database) => {
      const storedPath = resolveRegisteredAgentDatabaseStoredPath(database, params);
      const matchingPaths = [...new Set([storedPath, params.path, path.resolve(params.path)])];
      const db = getNodeSqliteKysely<NoxilAgentRegistryDatabase>(database.db);
      executeSqliteQuerySync(
        database.db,
        db
          .deleteFrom("agent_databases")
          .where("agent_id", "=", params.agentId)
          .where("path", "in", matchingPaths),
      );
      recordNoxilAgentDatabaseRegistryMutation(database, "remove", [params]);
      emitNoxilAgentDatabaseRegistryChange(params.agentId, database.db);
    },
    { env: params.env, initializationAgentPaths: [params.path] },
  );
  invalidateNoxilAgentDatabaseValidation(params.path, "agent database unregistration");
}

/** Remove every durable database registration owned by a deleted agent. */
export function unregisterNoxilAgentDatabases(params: {
  agentId: string;
  env?: NodeJS.ProcessEnv;
  database?: NoxilStateDatabase;
}): void {
  const options = {
    env: params.env,
    ...(params.database ? { database: params.database, path: params.database.path } : {}),
  };
  const removedPaths = runNoxilStateWriteTransaction((database) => {
    const db = getNodeSqliteKysely<NoxilAgentRegistryDatabase>(database.db);
    const removed = executeSqliteQuerySync(
      database.db,
      db.deleteFrom("agent_databases").where("agent_id", "=", params.agentId).returning("path"),
    );
    recordNoxilAgentDatabaseRegistryMutation(
      database,
      "remove",
      removed.rows.map((row) => ({
        agentId: params.agentId,
        path: resolveNoxilRegisteredAgentDatabasePath(database.path, row.path),
      })),
    );
    emitNoxilAgentDatabaseRegistryChange(params.agentId, database.db);
    return removed.rows.map((row) =>
      resolveNoxilRegisteredAgentDatabasePath(database.path, row.path),
    );
  }, options);
  invalidateNoxilAgentDatabaseValidationsForAgent(params.agentId, removedPaths);
}
