import { registerNodeSqliteDisposeCallback } from "../infra/kysely-sync-cache-state.js";
import { sqlPublicationAnchor, type EngineConnection } from "../infra/sql-connection.js";
import { runSqliteReadOperationSync } from "../infra/sqlite-schema-facts.js";
import { normalizeAgentId } from "../routing/session-key.js";
import { resolveGlobalSingleton } from "../shared/global-singleton.js";
import { isArtifactPreservingStateRead } from "./artifact-preserving-state-reads.js";
import {
  getNoxilAgentDatabaseIfOpen,
  retainAgentDatabase,
} from "./noxil-agent-db-borrower.js";
import type {
  NoxilAgentDatabase,
  NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import {
  createNoxilAgentDatabaseClaim,
  type NoxilAgentDatabaseClaim,
} from "./noxil-agent-db-identity.js";
import {
  openNoxilAgentDatabaseReadOnly,
  readNoxilAgentDatabase,
  readNoxilAgentDatabaseSnapshot,
  withFreshNoxilAgentDatabaseReadOnly,
  type NoxilAgentDatabaseReadOnlyResult,
  type NoxilAgentReadOnlyDatabase,
} from "./noxil-agent-db-readonly-open.js";
import {
  retainCachedNoxilAgentDatabaseReadOnly,
  withScopedNoxilAgentDatabaseReadOnly,
  type NoxilAgentDatabaseReadOnlyBehavior,
  NoxilAgentDatabaseReadOnlyScope,
} from "./noxil-agent-db-readonly-scope.js";
import {
  isIncognitoNoxilAgentSqlitePath,
  resolveNoxilAgentSqlitePath,
} from "./noxil-agent-db.paths.js";

const companions = resolveGlobalSingleton(
  Symbol.for("noxil.agentDatabaseReadOnlyCompanions"),
  () => new WeakMap<EngineConnection, NoxilAgentDatabaseReadOnlyScope>(),
);

export {
  openNoxilAgentDatabaseReadOnly,
  type NoxilAgentReadOnlyDatabase,
} from "./noxil-agent-db-readonly-open.js";

/**
 * Look up a process-held handle without adopting writer-side failures.
 *
 * Read-only reads are meant to survive a latched open failure or an ownership
 * mismatch that only the writable lifecycle cares about; those callers fall
 * back to a fresh connection, which reports the precise reason.
 */
function findOpenAgentDatabase(
  options: NoxilAgentDatabaseOptions,
): NoxilAgentDatabase | undefined {
  try {
    return getNoxilAgentDatabaseIfOpen(options);
  } catch {
    return undefined;
  }
}

/** Retain an existing store across awaits without materializing a writable database. */
export function retainNoxilAgentDatabaseReadOnly(
  options: NoxilAgentDatabaseOptions,
):
  | { found: true; database: NoxilAgentReadOnlyDatabase; claim: NoxilAgentDatabaseClaim }
  | { found: false; reason: "database-missing" | "schema-missing" } {
  if (isArtifactPreservingStateRead("agent", resolveNoxilAgentSqlitePath(options))) {
    const inspected = openNoxilAgentDatabaseReadOnly(options);
    return inspected.found
      ? {
          found: true,
          database: inspected.database,
          claim: createNoxilAgentDatabaseClaim(inspected.database, inspected.database.close),
        }
      : inspected;
  }
  const opened = findOpenAgentDatabase(options);
  if (opened && !opened.db.isTransaction) {
    return {
      found: true,
      database: opened,
      claim: createNoxilAgentDatabaseClaim(opened, retainAgentDatabase(opened.db)),
    };
  }
  const agentId = normalizeAgentId(options.agentId);
  const pathname = resolveNoxilAgentSqlitePath({ ...options, agentId });
  return retainCachedNoxilAgentDatabaseReadOnly({ ...options, agentId, path: pathname });
}

/** Read agent state without creating, registering, migrating, or joining its writable lifecycle. */
export function withNoxilAgentDatabaseReadOnly<T>(
  operation: (database: NoxilAgentReadOnlyDatabase) => T,
  options: NoxilAgentDatabaseOptions,
  behavior: NoxilAgentDatabaseReadOnlyBehavior = {},
): NoxilAgentDatabaseReadOnlyResult<T> {
  const agentId = normalizeAgentId(options.agentId);
  const pathname = resolveNoxilAgentSqlitePath({ ...options, agentId });
  if (isArtifactPreservingStateRead("agent", pathname)) {
    return withFreshNoxilAgentDatabaseReadOnly(operation, options, behavior);
  }
  if (isIncognitoNoxilAgentSqlitePath(pathname, { agentId, env: options.env })) {
    return { found: false, reason: "database-missing" };
  }
  // Borrow only outside a transaction so readers see committed rows.
  // The writer owns reused handles; this call closes only fresh connections.
  const processOpened = behavior.allowExtension
    ? undefined
    : findOpenAgentDatabase({ ...options, agentId });
  if (processOpened?.db.isTransaction) {
    /** Keep committed reads separate from the writer using the ordinary reader lifecycle. */
    const companionOptions = { ...options, agentId };
    let scope = companions.get(processOpened.db);
    if (!scope) {
      scope = new NoxilAgentDatabaseReadOnlyScope(true);
      const owned = scope;
      registerNodeSqliteDisposeCallback(sqlPublicationAnchor(processOpened.db), () =>
        owned.close(),
      );
      companions.set(processOpened.db, scope);
    }
    const owned = scope;
    return owned.run({ agentId: processOpened.agentId, path: processOpened.path }, () =>
      owned.read(operation, companionOptions, behavior),
    );
  }
  if (!processOpened) {
    return withScopedNoxilAgentDatabaseReadOnly(
      operation,
      { ...options, agentId, path: pathname },
      behavior,
    );
  }
  if (behavior.snapshot) {
    return readNoxilAgentDatabaseSnapshot(processOpened, operation);
  }
  // The migration owner publishes changes to the handle's shared schema admission.
  return runSqliteReadOperationSync(processOpened.db, () =>
    readNoxilAgentDatabase(processOpened, operation),
  );
}
