import { existsSync } from "node:fs";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import { openSqliteReadOnlyDatabase } from "../infra/sqlite-snapshot-source.js";
import { hasUpdateDoctorMigrationCapture } from "../infra/update-doctor-migration-context.js";
import type {
  NoxilStateDatabaseOptions,
  NoxilStateDatabaseSchemaMigration,
} from "./noxil-state-db-contract.js";
import { isStatePostgres } from "./noxil-state-db-engine.js";
import {
  withExistingNoxilStateDatabaseArtifactPreservingReadOnly,
  withExistingNoxilStateDatabaseArtifactPreservingReadOnlyAsync,
} from "./noxil-state-db-readonly.js";
import { detectNoxilStateDatabaseSchemaMigrationsFromDatabase } from "./noxil-state-db-schema-repair.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";

/** Doctor prepares its private source before entering synchronous schema inspection. */
export async function detectNoxilStateDatabaseSchemaMigrationsAsync(
  options: NoxilStateDatabaseOptions = {},
): Promise<NoxilStateDatabaseSchemaMigration[]> {
  const pathname = resolveDatabasePath(options);
  return (
    (await withExistingNoxilStateDatabaseArtifactPreservingReadOnlyAsync(
      ({ db }) =>
        isPostgresSqlConnection(db)
          ? []
          : detectNoxilStateDatabaseSchemaMigrationsFromDatabase(db, pathname),
      { ...options, path: pathname },
    )) ?? []
  );
}

export function detectNoxilStateDatabaseSchemaMigrations(
  options: NoxilStateDatabaseOptions = {},
  behavior: { artifactPreservingReadOnly?: boolean } = {},
): NoxilStateDatabaseSchemaMigration[] {
  const pathname = resolveDatabasePath(options);
  if (!existsSync(pathname)) {
    return [];
  }
  if (
    isStatePostgres() ||
    behavior.artifactPreservingReadOnly ||
    hasUpdateDoctorMigrationCapture()
  ) {
    return (
      withExistingNoxilStateDatabaseArtifactPreservingReadOnly(
        ({ db }) => {
          if (isPostgresSqlConnection(db)) {
            // PostgreSQL's engine owner admits its migrations; these inspect legacy SQLite layouts.
            return [];
          }
          return detectNoxilStateDatabaseSchemaMigrationsFromDatabase(db, pathname);
        },
        { ...options, path: pathname },
      ) ?? []
    );
  }
  const db = openSqliteReadOnlyDatabase(pathname, { readOnly: true });
  try {
    return detectNoxilStateDatabaseSchemaMigrationsFromDatabase(db, pathname);
  } finally {
    db.close();
  }
}
