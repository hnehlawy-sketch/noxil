import fs from "node:fs";
import { resolveSqliteDatabaseFilePaths } from "../infra/sqlite-files.js";
import { clearNoxilDatabaseQuarantine } from "../state/noxil-quarantine-store.js";
import {
  assertNoxilStateDatabaseForMaintenance,
  clearNoxilStateDatabaseOpenFailure,
  ensureNoxilStatePermissions,
  isNoxilStateDatabaseOpen,
} from "../state/noxil-state-db.js";
import { resolveNoxilStateSqlitePath } from "../state/noxil-state-db.paths.js";
import { assertNoxilStateWriteAllowed } from "../state/noxil-state-ownership.js";
import { compactDoctorSqliteFile } from "./doctor-sqlite-compact.js";
import { withDoctorSqliteMaintenanceLock } from "./doctor-sqlite-maintenance-lock.js";

/** Compact only the canonical shared state database resolved for this invocation. */
export async function runDoctorStateSqliteCompact(options: { env?: NodeJS.ProcessEnv } = {}) {
  const env = options.env ?? process.env;
  const sqlitePath = resolveNoxilStateSqlitePath(env);
  const stat = fs.lstatSync(sqlitePath, { throwIfNoEntry: false });
  if (!stat) {
    return {
      mode: "compact" as const,
      path: sqlitePath,
      reason: "missing" as const,
      skipped: true as const,
    };
  }
  if (!stat.isFile()) {
    throw new Error(`Noxil state database is not a regular file: ${sqlitePath}`);
  }
  return await withDoctorSqliteMaintenanceLock({
    env,
    operation: "state SQLite compaction",
    protectedPaths: resolveSqliteDatabaseFilePaths(sqlitePath),
    run: (authority) => {
      authority.assertCurrent();
      if (isNoxilStateDatabaseOpen()) {
        throw new Error(
          "The shared Noxil state database is already open in this process. Stop Noxil and retry.",
        );
      }

      const compact = compactDoctorSqliteFile({
        afterSuccess: () => {
          if (!clearNoxilDatabaseQuarantine(sqlitePath, { env })) {
            throw new Error(
              `Noxil state database ${sqlitePath} was compacted, but its persisted quarantine record could not be cleared. Rerun noxil doctor --fix so the database is not refused again.`,
            );
          }
          clearNoxilStateDatabaseOpenFailure(sqlitePath);
          ensureNoxilStatePermissions(sqlitePath, env);
        },
        sqlitePath,
        validateBeforeMutation: (database) => {
          authority.assertCurrent();
          assertNoxilStateWriteAllowed({ database, databasePath: sqlitePath, env });
          assertNoxilStateDatabaseForMaintenance(database, { pathname: sqlitePath });
        },
      });
      return {
        ...compact,
        mode: "compact" as const,
        path: sqlitePath,
        skipped: false as const,
      };
    },
  });
}
