import { isPromiseLike } from "@noxil/normalization-core/promise-like";
import { requireNativeDatabaseFile } from "../infra/database-engine/physical-facts.js";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import {
  SqliteCoordinatorError,
  throwSqliteLifecycleErrors,
} from "../infra/sqlite-lifecycle-errors.js";
import { runSqliteReadOperationSync } from "../infra/sqlite-schema-facts.js";
import { assertTransactionUsable, runSqliteReadSnapshotSync } from "../infra/sqlite-transaction.js";
import { assertExistingDatabaseIdentity } from "../infra/sqlite-worker-identity.js";
import { hasUpdateDoctorMigrationCapture } from "../infra/update-doctor-migration-context.js";
import {
  getNoxilDatabaseMaintenanceResourceScope,
  getNoxilDatabaseMaintenanceScope,
  isStateDatabaseReadAdmissionInvalidatedError,
} from "./noxil-state-db-async-lifecycle.js";
import {
  captureNoxilStateDatabaseReadAdmission,
  noxilStateDatabaseCache,
  registerNoxilStateDatabaseAsyncResource,
  requireNoxilStateDatabaseIdentity,
  retainNoxilStateDatabaseForIndependentRead,
} from "./noxil-state-db-cache.js";
import type {
  NoxilStateDatabaseOptions,
  NoxilStateSchemaReadAdmission,
} from "./noxil-state-db-contract.js";
import { isStatePostgres } from "./noxil-state-db-engine.js";
import {
  assertStateReadSchema,
  openNoxilStateReadConnection,
  type NoxilStateReadConnection,
} from "./noxil-state-db-read-connection.js";
import { canReadWarmNativeSourceIndependently } from "./noxil-state-db-readonly-reuse.js";
import { withCurrentNoxilStateReadScope } from "./noxil-state-db-readonly.js";
import { admitStateSchemaFacts } from "./noxil-state-db-schema-version.js";
import { allowsMaintenanceLiveAuthorityReads } from "./noxil-state-maintenance-context.js";
import type { NoxilStateReadOnlyDatabase } from "./noxil-state-read.types.js";

type CurrentWarmReadResult<T> = { available: false } | { available: true; value: T };

/** Mutating maintenance can retain an independent current reader under its exact source lifetime. */
export function createNoxilStateCurrentWarmReader<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions,
  openStateSchemaReadAdmission?: NoxilStateSchemaReadAdmission,
): () => CurrentWarmReadResult<T> {
  let bound:
    | {
        path: string;
        scope: ReturnType<typeof getNoxilDatabaseMaintenanceScope>;
        read(): CurrentWarmReadResult<T>;
      }
    | undefined;
  return () => {
    return withCurrentNoxilStateReadScope(options, (pathname) => {
      const scope = getNoxilDatabaseMaintenanceScope();
      if (!scope?.ownsSchemaMaintenance || (bound && bound.scope !== scope)) {
        return { available: false };
      }
      // Captured SQLite migrations retain native exclusion across commits. An idle
      // independent WAL reader would block that exclusion; use fresh private reads.
      if (!isStatePostgres() && hasUpdateDoctorMigrationCapture()) {
        return { available: false };
      }
      if (isStatePostgres()) {
        requireNativeDatabaseFile("postgres", "repair");
      }
      if (bound && bound.path !== pathname) {
        throw new Error("Current shared-state reader cannot change its database before cleanup");
      }
      if (!bound) {
        const native = noxilStateDatabaseCache.getCachedNoxilStateDatabase(pathname, {
          readOnly: true,
        });
        const liveSource = allowsMaintenanceLiveAuthorityReads(scope, pathname);
        if (!native?.db.isOpen && !liveSource) {
          return { available: false };
        }
        const sourceScope = native && getNoxilDatabaseMaintenanceResourceScope(native.db);
        if (sourceScope && sourceScope !== scope) {
          return { available: false };
        }
        const admission = captureNoxilStateDatabaseReadAdmission(pathname);
        const identity = native ? requireNoxilStateDatabaseIdentity(native) : admission.identity;
        if (
          !identity.key.startsWith("file:") ||
          (native && !canReadWarmNativeSourceIndependently(native, pathname, identity.key))
        ) {
          return { available: false };
        }
        // Doctor's post-backup live source belongs to this scope even without a
        // cached writer; private pre-backup inspection still needs source retention.
        const retained = native
          ? retainNoxilStateDatabaseForIndependentRead(pathname, "cached-read")
          : undefined;
        if (native && !retained) {
          return { available: false };
        }
        let connection: ReturnType<typeof openNoxilStateReadConnection>;
        try {
          connection = openNoxilStateReadConnection(pathname, pathname, identity.key);
        } catch (error) {
          try {
            retained?.release();
          } catch (cleanupError) {
            throwSqliteLifecycleErrors(
              [error, cleanupError],
              "Current shared-state reader open and cleanup failed.",
            );
          }
          throw error;
        }
        let active = true;
        let unregister = () => {};
        const assertCurrent = () => {
          if (!active) {
            throw new Error("Current shared-state reader is closed");
          }
          scope?.assertReadAdmission();
          try {
            admission.assertCurrent();
          } catch (error) {
            if (!isStateDatabaseReadAdmissionInvalidatedError(error)) {
              throw error;
            }
            // Maintenance revoked this generation; the fallback owns fresh admission.
            close();
            return false;
          }
          retained?.assertCurrent();
          assertExistingDatabaseIdentity(pathname, identity.key);
          noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(
            pathname,
            options.env ?? process.env,
          );
          return true;
        };
        const close = () => {
          if (!active) {
            return;
          }
          if (!connection.close()) {
            throw new Error("Current shared-state reader cleanup is incomplete");
          }
          retained?.release();
          active = false;
          if (bound === reader) {
            bound = undefined;
          }
          unregister();
        };
        const reader = {
          path: pathname,
          scope,
          read(): CurrentWarmReadResult<T> {
            if (!assertCurrent()) {
              return { available: false };
            }
            const result = runNoxilStateCurrentReadConnection(
              connection,
              operation,
              openStateSchemaReadAdmission,
            );
            retained?.observe();
            return { available: true, value: result };
          },
        };
        const resource = {
          async close(closingIdentity?: { key: string; canonicalPath: string }) {
            if (
              !active ||
              (closingIdentity &&
                closingIdentity.key !== identity.key &&
                closingIdentity.canonicalPath !== identity.canonicalPath)
            ) {
              return;
            }
            close();
          },
        };
        unregister = registerNoxilStateDatabaseAsyncResource(resource);
        scope?.own(resource, "shared-resources", () => resource.close());
        bound = reader;
      }
      return bound.read();
    });
  };
}

/** An independent current reader keeps composite policy rows in one bounded snapshot. */
function runNoxilStateCurrentReadConnection<T>(
  connection: NoxilStateReadConnection,
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  openStateSchemaReadAdmission?: NoxilStateSchemaReadAdmission,
): T {
  const { db, path: pathname } = connection.database;
  let closeAdmission: (() => void) | undefined;
  const errors: unknown[] = [];
  let result!: T;
  try {
    if (isPostgresSqlConnection(db)) {
      requireNativeDatabaseFile("postgres", "repair");
    }
    // Explicit Doctor inspection retains its checks; ordinary runtime reads have no callback.
    closeAdmission = openStateSchemaReadAdmission?.(db);
    const context = openStateSchemaReadAdmission ? "doctor-maintenance" : "runtime";
    runSqliteReadOperationSync(db, () => {
      // The schema owner already retains validation for this physical database.
      admitStateSchemaFacts(db, pathname, context);
      assertStateReadSchema(db, pathname, undefined, context);
    });
    result = runSqliteReadSnapshotSync(db, () => {
      const value = operation(connection.database);
      if (isPromiseLike(value)) {
        throw new SqliteCoordinatorError("SQLite current-authority read must remain synchronous");
      }
      return value;
    });
  } catch (error) {
    errors.push(error);
  }
  try {
    closeAdmission?.();
  } catch (error) {
    errors.push(error);
  }
  try {
    assertTransactionUsable(db);
  } catch (error) {
    errors.push(error);
  }
  throwSqliteLifecycleErrors(errors, "Current shared-state read and schema cleanup failed.");
  return result;
}
