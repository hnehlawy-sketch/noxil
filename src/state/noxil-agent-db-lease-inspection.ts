import fs from "node:fs";
import path from "node:path";
import { withEngineStoreAdmission } from "../infra/database-engine/admission-scope.js";
import { hasErrnoCode } from "../infra/errno.js";
import type { EngineConnection } from "../infra/sql-connection.js";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import { runWithSqliteBusyTimeout } from "../infra/sqlite-busy-timeout.js";
import { resolveSqliteInspectionSignal } from "../infra/sqlite-readonly-worker-context.js";
import { prepareSqliteReadOnlyLocation } from "../infra/sqlite-snapshot-source.js";
import { isLiveStateRead } from "./artifact-preserving-state-reads.js";
import { createAgentDatabaseLeaseStaleReasonReader } from "./noxil-agent-db-lease-provenance.js";
import { readAgentDatabaseLeases } from "./noxil-agent-db-lease-rows.js";
import { NoxilAgentDatabaseLeaseActiveError } from "./noxil-agent-db-lease.js";
import { noxilStateDatabaseCache } from "./noxil-state-db-cache.js";
import type {
  NoxilStateDatabaseOptions,
  NoxilStateSchemaReadAdmission,
} from "./noxil-state-db-contract.js";
import { isStatePostgres } from "./noxil-state-db-engine.js";
import { withNoxilStateReadOnlyLocation } from "./noxil-state-db-read-connection.js";
import { tableExists } from "./noxil-state-db-schema-helpers.js";
import { resolveNoxilStateSqlitePath } from "./noxil-state-db.paths.js";

/** Read-only diagnostic observation; an empty result never grants maintenance authority. */
export async function readActiveNoxilAgentDatabaseLeasesReadOnly(
  options: NoxilStateDatabaseOptions = {},
  admitSchema?: NoxilStateSchemaReadAdmission,
  signal = resolveSqliteInspectionSignal(),
): Promise<ReturnType<typeof readAgentDatabaseLeases>> {
  signal?.throwIfAborted();
  const pathname = path.resolve(options.path ?? resolveNoxilStateSqlitePath(options.env));
  try {
    await fs.promises.stat(pathname);
  } catch (error) {
    if (hasErrnoCode(error, "ENOENT")) {
      return [];
    }
    throw error;
  }
  // Doctor must inspect a restored database before clearing its quarantine receipt.
  const cached = noxilStateDatabaseCache.isNoxilStateDatabaseOpen(pathname)
    ? noxilStateDatabaseCache.getNoxilStateDatabaseIfOpenAtPath(pathname)
    : undefined;
  if (!cached) {
    const prepared =
      isStatePostgres() || isLiveStateRead()
        ? undefined
        : await prepareSqliteReadOnlyLocation(pathname, {
            signal,
            preserveSourceArtifacts: true,
            requireCleanup: true,
            reuse: true,
          });
    try {
      signal?.throwIfAborted();
      return withEngineStoreAdmission(() =>
        withNoxilStateReadOnlyLocation(
          ({ db }) => readActiveNoxilAgentDatabaseLeasesInDatabase(db),
          pathname,
          prepared?.location ?? pathname,
          admitSchema,
          undefined,
          prepared?.cleanupRoot,
        ),
      );
    } finally {
      await prepared?.cleanupAsync();
    }
  }
  signal?.throwIfAborted();
  return withEngineStoreAdmission(() => {
    const closeAdmission = isPostgresSqlConnection(cached.db)
      ? undefined
      : admitSchema?.(cached.db);
    try {
      return readActiveNoxilAgentDatabaseLeasesInDatabase(cached.db);
    } finally {
      closeAdmission?.();
    }
  });
}

/** A held shared-state transaction can inspect its own leases without another reader. */
export function readActiveNoxilAgentDatabaseLeasesInDatabase(database: EngineConnection) {
  const read = () => {
    if (!tableExists(database, "agent_database_leases")) {
      return [];
    }
    const staleReasonFor = createAgentDatabaseLeaseStaleReasonReader();
    return readAgentDatabaseLeases(database).filter((row) => !staleReasonFor(row));
  };
  return isPostgresSqlConnection(database) ? read() : runWithSqliteBusyTimeout(database, 250, read);
}

/** Doctor holds both lifecycle coordinators before checking writers, without schema repair. */
export async function assertNoNoxilAgentDatabaseLeasesReadOnly(
  options: NoxilStateDatabaseOptions = {},
  admitSchema?: NoxilStateSchemaReadAdmission,
  signal?: AbortSignal,
): Promise<void> {
  const owners = await readActiveNoxilAgentDatabaseLeasesReadOnly(options, admitSchema, signal);
  const [owner] = owners;
  if (owner) {
    throw new NoxilAgentDatabaseLeaseActiveError(
      `Agent ${owner.agent_id} database is still open in process ${owner.owner_pid}; stop the Gateway and other Noxil processes, or reboot, then rerun noxil doctor --fix.`,
      [...new Set(owners.map((row) => row.owner_pid))],
    );
  }
}
