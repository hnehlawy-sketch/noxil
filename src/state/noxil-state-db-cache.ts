import {
  assertStateDatabaseAccessAllowed,
  assertStateDatabaseReadAllowed,
  type PreparedStateDatabaseReadAccess,
} from "../infra/gateway-state-owner.js";
import { registerNodeSqliteKyselyQueryErrorHandler } from "../infra/kysely-sync-cache-state.js";
import { registerProcessExitCleanup } from "../infra/process-exit-cleanup.js";
import { isPostgresSqlConnection, type EngineConnection } from "../infra/sql-connection.js";
import {
  observeSqliteDatabaseAdmissionLocation,
  retireSqliteDatabaseDescriptorCustody,
} from "../infra/sqlite-database-admission.js";
import { isSqliteCorruptionError } from "../infra/sqlite-error-diagnostics.js";
import { throwSqliteLifecycleErrors } from "../infra/sqlite-lifecycle-errors.js";
import { createSqliteTerminalOpenLatch } from "../infra/sqlite-terminal-open-latch.js";
import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import { readGlobalSingleton, resolveGlobalSingleton } from "../shared/global-singleton.js";
import { NoxilQuarantineReadCleanupError } from "./noxil-quarantine-error.js";
import { readNoxilDatabaseQuarantineFailure } from "./noxil-quarantine-store.js";
import {
  createNoxilStateDatabaseAsyncLifecycle,
  getNoxilDatabaseMaintenanceScope,
  isNoxilDatabaseMaintenanceResourceOwned,
  observeNoxilDatabaseMaintenanceResource,
  type NoxilStateDatabaseReadAdmission,
} from "./noxil-state-db-async-lifecycle.js";
import {
  assertStateDatabaseBorrowersReleased,
  createStateDatabaseRetainer,
  joinStateDatabaseBorrowersReleased,
  type StateDatabaseBorrowers,
} from "./noxil-state-db-borrow.js";
import { createStateDatabaseCacheAdmission } from "./noxil-state-db-cache.admission.js";
import { createStateDatabaseIdleRetirement } from "./noxil-state-db-cache.idle.js";
import type { StateDatabaseLifecycle } from "./noxil-state-db-cache.types.js";
import { createStateDatabaseWalOwner } from "./noxil-state-db-cache.wal.js";
import {
  STATE_DATABASE_LIFECYCLE_KEY,
  type NoxilStateDatabase,
  type NoxilStateDatabaseCloseOptions,
  type NoxilStateDatabaseLifecycleEvent,
  type StateDatabaseHandle,
} from "./noxil-state-db-contract.js";
import {
  closeStateDatabaseHandle,
  readTrackedStateDatabaseIdentity,
} from "./noxil-state-db-handle.js";
import { invalidateNoxilStateRuntimeIntegrity } from "./noxil-state-db-integrity-admission.js";
import { retainSqliteDatabaseRemovalExclusion } from "./noxil-state-db-removal-exclusion.js";
import { assertExistingNoxilStateSchemaCacheAdmission } from "./noxil-state-db-schema-policy.js";
import { noxilStateSnapshotOwners } from "./noxil-state-db-snapshot-owner.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";

const stateDatabaseLifecycle = resolveGlobalSingleton<StateDatabaseLifecycle>(
  STATE_DATABASE_LIFECYCLE_KEY,
  () => ({
    cachedDatabases: new Map<string, NoxilStateDatabase>(),
    retainedDatabaseHandles: new Map<EngineConnection, StateDatabaseHandle>(),
    idleTimers: new WeakMap(),
    idleReferences: new WeakMap(),
    unregisterRetainedExitClose: undefined,
    databaseIdentities: new WeakMap<EngineConnection, DatabasePathIdentity>(),
    borrowers: new WeakMap<EngineConnection, StateDatabaseBorrowers>(),
    databaseLifecycleListeners: new Set<(event: NoxilStateDatabaseLifecycleEvent) => void>(),
    terminalOpenLatch: createSqliteTerminalOpenLatch({
      closeByPath: (pathname, error) => cacheAdmission.closeTerminalFailure(pathname, error),
    }),
    asyncResources: createNoxilStateDatabaseAsyncLifecycle(),
  }),
  () => closeNoxilStateDatabaseAsync(),
  "shared-state",
);
const {
  cachedDatabases,
  retainedDatabaseHandles,
  idleTimers,
  idleReferences,
  databaseIdentities,
  borrowers,
  databaseLifecycleListeners,
  terminalOpenLatch,
  asyncResources,
} = stateDatabaseLifecycle;

const { touch: touchStateDatabase, retain: retainNoxilStateDatabaseForIdle } =
  createStateDatabaseIdleRetirement(stateDatabaseLifecycle, retireNoxilStateDatabaseHandle);
const {
  register: registerStateDatabaseWalAdmission,
  readHealth: readNoxilStateWalHealth,
  ownRetirement: ownStateDatabaseRetirement,
  stop: stopNoxilStateDatabaseMaintenance,
} = createStateDatabaseWalOwner(
  stateDatabaseLifecycle,
  retainNoxilStateDatabaseForIdle,
  requireNoxilStateDatabaseIdentity,
);
export { readNoxilStateWalHealth, retainNoxilStateDatabaseForIdle };

function notifyNoxilStateDatabaseLifecycle(event: NoxilStateDatabaseLifecycleEvent): void {
  const notification =
    event.kind === "open-error"
      ? { ...event, identity: event.identity ?? asyncResources.knownIdentity(event.path) }
      : event;
  for (const listener of databaseLifecycleListeners) {
    listener(notification);
  }
}

function notifyNoxilStateDatabaseClosed(database: StateDatabaseHandle): void {
  notifyNoxilStateDatabaseLifecycle({
    kind: "closed",
    path: database.path,
    identity: requireNoxilStateDatabaseIdentity(database),
  });
}

export function requireNoxilStateDatabaseIdentity(
  database: Pick<StateDatabaseHandle, "db">,
): DatabasePathIdentity {
  const identity = databaseIdentities.get(database.db);
  if (!identity) {
    throw new Error("Published shared-state owner has no recorded database identity");
  }
  return identity;
}

const cacheAdmission = createStateDatabaseCacheAdmission({
  cachedDatabases,
  evict: evictCachedNoxilStateDatabase,
  invalidate: (pathname) => asyncResources.invalidate(pathname),
  notifyTerminalFailure: (pathname, error) =>
    notifyNoxilStateDatabaseLifecycle({
      kind: "terminal-failure",
      path: pathname,
      error,
      identity: asyncResources.knownIdentity(pathname),
    }),
});

export function registerNoxilStateDatabaseLifecycleListener(
  listener: (event: NoxilStateDatabaseLifecycleEvent) => void,
): () => void {
  databaseLifecycleListeners.add(listener);
  for (const database of cachedDatabases.values()) {
    if (database.db.isOpen) {
      listener({
        kind: "opened",
        database,
        identity: requireNoxilStateDatabaseIdentity(database),
      });
    }
  }
  return () => databaseLifecycleListeners.delete(listener);
}

/** Invalidate path-scoped projections on non-open database lifecycle events. */
export function registerNoxilStatePathCacheInvalidation<Key, Value extends { path: string }>(
  cache: Map<Key, Value>,
): () => void {
  return registerNoxilStateDatabaseLifecycleListener((event) => {
    if (event.kind !== "opened") {
      for (const [key, value] of cache) {
        if (value.path === (event.identity?.canonicalPath ?? event.path)) {
          cache.delete(key);
        }
      }
    }
  });
}

function retainStateDatabaseClose(database: StateDatabaseHandle): void {
  retainedDatabaseHandles.set(database.db, database);
  stateDatabaseLifecycle.unregisterRetainedExitClose ??= registerProcessExitCleanup(
    closeNoxilStateDatabase,
  );
}

function ownMaintenanceStateDatabaseHandle(database: StateDatabaseHandle): void {
  getNoxilDatabaseMaintenanceScope()?.own(database.db, "shared-handles", async () => {
    const closingScope = getNoxilDatabaseMaintenanceScope();
    if (!closingScope || !isNoxilDatabaseMaintenanceResourceOwned(database.db, closingScope)) {
      return;
    }
    if (
      cachedDatabases.get(database.path) === database ||
      retainedDatabaseHandles.get(database.db) === database
    ) {
      await database.walMaintenance?.stop();
      if (
        isNoxilDatabaseMaintenanceResourceOwned(database.db, closingScope) &&
        (cachedDatabases.get(database.path) === database ||
          retainedDatabaseHandles.get(database.db) === database)
      ) {
        retireNoxilStateDatabaseHandle(database, false);
      }
    }
  });
}

function closeUnpublishedNoxilStateDatabaseHandle(database: StateDatabaseHandle): unknown[] {
  const errors = closeNoxilStateDatabaseHandle(database);
  if (retainedDatabaseHandles.get(database.db) === database) {
    ownMaintenanceStateDatabaseHandle(database);
  }
  return errors;
}

/** Retain one exact canonical native owner; only the final reference retires its handle. */
export const {
  retain: retainNoxilStateDatabase,
  borrowForRead: borrowNoxilStateDatabaseForAsyncRead,
  retainForIndependentRead: retainNoxilStateDatabaseForIndependentRead,
} = createStateDatabaseRetainer(stateDatabaseLifecycle, {
  assertOpen(pathname, ownership, access) {
    assertNoxilStateDatabaseOpenAllowed(pathname, ownership, access);
    assertExistingNoxilStateSchemaCacheAdmission(pathname, stateDatabaseLifecycle);
  },
  capture: (pathname) => asyncResources.capture(pathname),
  retire: retireNoxilStateDatabaseHandle,
  retainFailed: retainStateDatabaseClose,
  ownRetirement: ownStateDatabaseRetirement,
  touch: touchStateDatabase,
});

/** Close both physical-handle owners while retaining every cleanup failure. */
function closeNoxilStateDatabaseHandle(
  database: StateDatabaseHandle,
  options?: Parameters<NoxilStateDatabase["walMaintenance"]["close"]>[0],
): unknown[] {
  clearTimeout(idleTimers.get(database.db));
  idleTimers.delete(database.db);
  try {
    assertStateDatabaseBorrowersReleased(borrowers.get(database.db), database.path);
  } catch (error) {
    const owner = borrowers.get(database.db);
    if (owner) {
      owner.retiring = true;
      // Deferred native cleanup keeps this exact request, not the last read pin's scope.
      owner.retirement = {
        ordinary: true,
        isCurrent: () => true,
        retire: () => {
          throwSqliteLifecycleErrors(
            closeNoxilStateDatabaseHandle(database, options),
            `Noxil state database cleanup failed for ${database.path}.`,
          );
          owner.cleanupComplete = true;
          borrowers.delete(database.db);
        },
      };
    }
    retainStateDatabaseClose(database);
    return [error];
  }
  idleReferences.delete(database.db);
  noxilStateSnapshotOwners.release(database.db);
  const { errors, cleanupPending } = closeStateDatabaseHandle(database, options);
  if (database.db.isOpen || cleanupPending) {
    retainStateDatabaseClose(database);
  } else {
    retainedDatabaseHandles.delete(database.db);
  }
  // A failed native close retains physical custody, never a successful cache hit.
  if (cachedDatabases.get(database.path)?.db === database.db) {
    cachedDatabases.delete(database.path);
  }
  if (retainedDatabaseHandles.size === 0) {
    stateDatabaseLifecycle.unregisterRetainedExitClose?.();
    stateDatabaseLifecycle.unregisterRetainedExitClose = undefined;
  }
  return errors;
}

function evictCachedNoxilStateDatabase(database: NoxilStateDatabase): boolean {
  if (!isPostgresSqlConnection(database.db)) {
    invalidateNoxilStateRuntimeIntegrity(database.db);
  }
  if (cachedDatabases.get(database.path) !== database) {
    return false;
  }
  // Remove ownership before cleanup. A poisoned native handle can reject close,
  // but it must never remain discoverable as the process-wide shared handle.
  asyncResources.invalidate(database.path);
  cachedDatabases.delete(database.path);
  notifyNoxilStateDatabaseClosed(database);
  // A poisoned cache owner is not the database lifecycle owner. PASSIVE avoids
  // waiting on readers or resetting recovery frames another connection needs.
  closeNoxilStateDatabaseHandle(database, { checkpointMode: "PASSIVE" });
  return true;
}

/** Evict an exact cached shared-state owner after a proven corruption read. */
function evictNoxilStateDatabaseAfterCorruption(
  database: NoxilStateDatabase,
  error: unknown,
): boolean {
  return isSqliteCorruptionError(error) && evictCachedNoxilStateDatabase(database);
}

/** Publish a fully opened handle and bind query corruption to its exact cache owner. */
function publishNoxilStateDatabase(
  database: NoxilStateDatabase,
  env: NodeJS.ProcessEnv,
): NoxilStateDatabase {
  const { db, path: pathname } = database;
  const { identity, admission } = asyncResources.publish(pathname);
  // Lifecycle settlement retains this projection after native disposal clears its identity.
  databaseIdentities.set(db, readTrackedStateDatabaseIdentity(db) ?? identity);
  cachedDatabases.set(pathname, database);
  registerStateDatabaseWalAdmission(database, identity, admission, env);
  touchStateDatabase(database);
  noxilStateSnapshotOwners.register(database, () => cachedDatabases.get(pathname));
  ownMaintenanceStateDatabaseHandle(database);
  notifyNoxilStateDatabaseLifecycle({ kind: "opened", database, identity });
  if (!isPostgresSqlConnection(db)) {
    registerNodeSqliteKyselyQueryErrorHandler(db, (error) => {
      // Write transactions own rollback and evict at their outer boundary.
      if (!db.isTransaction && isSqliteCorruptionError(error)) {
        evictCachedNoxilStateDatabase(database);
      }
    });
  }
  terminalOpenLatch.clear(pathname);
  return database;
}

/** Looking up an admitted handle does not consume schema or row facts. */
function getCachedNoxilStateDatabase(
  pathname: string,
  options?: { readOnly: true },
): NoxilStateDatabase | undefined {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  const runtimeFailure = terminalOpenLatch.get(resolvedPath);
  if (runtimeFailure) {
    throw runtimeFailure;
  }
  const database = readCachedNoxilStateDatabase(resolvedPath, options?.readOnly === true);
  if (database) {
    touchStateDatabase(database);
  }
  return database;
}

function readCachedNoxilStateDatabase(
  resolvedPath: string,
  readOnly: boolean,
): NoxilStateDatabase | undefined {
  const maintenance = getNoxilDatabaseMaintenanceScope();
  if (readOnly) {
    maintenance?.assertReadAdmission();
  } else {
    maintenance?.assertAdmission();
  }
  assertExistingNoxilStateSchemaCacheAdmission(resolvedPath, stateDatabaseLifecycle);
  const database = cachedDatabases.get(resolvedPath);
  if (database && borrowers.get(database.db)?.retiring) {
    throw new Error(`Noxil state database native borrower cleanup is pending: ${resolvedPath}`);
  }
  return database;
}

/** Fact checks retain admission, not idle handles; native transactions expose staged facts. */
export function prepareNoxilStateCachedRead(pathname: string) {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  getCachedNoxilStateDatabase(resolvedPath, { readOnly: true });
  // Terminal failures invalidate this admission before closing the native owner.
  const admission = asyncResources.capture(resolvedPath);
  return () => {
    admission.assertCurrent();
    return readCachedNoxilStateDatabase(resolvedPath, true);
  };
}

/** Keep the admitted revision live while a synchronous reader consumes its row facts. */
function withCachedNoxilStateDatabase<T>(
  pathname: string,
  options: { readOnly: true } | undefined,
  operation: (database: NoxilStateDatabase) => T,
): T | undefined {
  const database = getCachedNoxilStateDatabase(pathname, options);
  return database && cacheAdmission.read(database, operation);
}

function getNoxilStateDatabaseIfOpenAtPath(pathname: string): NoxilStateDatabase | undefined {
  const cached = getCachedNoxilStateDatabase(pathname);
  observeNoxilDatabaseMaintenanceResource(cached?.db.isOpen ? cached.db : undefined);
  return cached?.db.isOpen ? cached : undefined;
}

/** Remove a closed cached owner while fresh-open access is held. */
function closeStaleCachedNoxilStateDatabase(database: NoxilStateDatabase): void {
  if (cachedDatabases.get(database.path) !== database) {
    return;
  }
  asyncResources.invalidate(database.path);
  const errors = closeNoxilStateDatabaseHandle(database);
  notifyNoxilStateDatabaseClosed(database);
  throwSqliteLifecycleErrors(
    errors,
    `Stale Noxil state database cleanup failed for ${database.path}.`,
  );
}

/** Latch integrity refusals so later opens fail without rescanning. */
export function recordNoxilStateDatabaseOpenFailure(pathname: string, error: Error): void {
  terminalOpenLatch.record(resolveDatabasePath({ path: pathname }), error);
}

/** Clear a terminal open failure after doctor rewrites the database file. */
export function clearNoxilStateDatabaseOpenFailure(pathname: string): void {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  terminalOpenLatch.clear(resolvedPath);
  asyncResources.invalidate(resolvedPath);
  notifyNoxilStateDatabaseLifecycle({
    kind: "failure-cleared",
    path: resolvedPath,
    identity: asyncResources.knownIdentity(resolvedPath),
  });
}

/** Validate the canonical terminal fact before acquiring a domain-operation lease. */
export async function getNoxilStateDatabaseTerminalFailureAsync(
  context: NoxilStateWorkerContext,
  signal?: AbortSignal,
): Promise<Error | undefined> {
  context.admission.assertCurrent();
  signal?.throwIfAborted();
  return terminalOpenLatch.get(context.admission.databasePath);
}

/** Reject shared-state access after a process-local terminal failure. */
function assertNoxilStateDatabaseOpenAllowed(
  pathname: string,
  ownership?: "cached-read",
  access?: PreparedStateDatabaseReadAccess,
): void {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  const assertAllowed =
    ownership === "cached-read" ? assertStateDatabaseReadAllowed : assertStateDatabaseAccessAllowed;
  if (ownership === "cached-read" && access) {
    access.assertReadAllowed();
  } else {
    assertAllowed(pathname);
  }
  const { identity } = asyncResources.capture(resolvedPath);
  const terminalFailure = terminalOpenLatch.get(resolvedPath);
  if (terminalFailure) {
    throw terminalFailure;
  }
  for (const database of retainedDatabaseHandles.values()) {
    if (
      borrowers.get(database.db)?.retiring &&
      (database.path === resolvedPath || databaseIdentities.get(database.db)?.key === identity.key)
    ) {
      throw new Error(`Noxil state database native borrower cleanup is pending: ${pathname}`);
    }
  }
}

function recordNoxilStateDatabaseLifecycleOpenError(pathname: string, error: unknown): void {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  notifyNoxilStateDatabaseLifecycle({ kind: "open-error", path: resolvedPath, error });
}

function assertNoxilStateDatabaseFreshOpenAllowedAtPath(
  pathname: string,
  env: NodeJS.ProcessEnv,
  onNativeCleanupFailure?: (error: NoxilQuarantineReadCleanupError) => void,
  refreshQuarantineIdentity?: true,
): void {
  assertNoxilStateDatabaseOpenAllowed(pathname);
  let quarantineFailure: Error | undefined;
  try {
    const options = { env, refreshIdentity: refreshQuarantineIdentity };
    quarantineFailure = readNoxilDatabaseQuarantineFailure("state", pathname, options);
  } catch (error) {
    if (!(error instanceof NoxilQuarantineReadCleanupError)) {
      throw error;
    }
    onNativeCleanupFailure?.(error);
  }
  if (quarantineFailure?.cause instanceof NoxilQuarantineReadCleanupError) {
    onNativeCleanupFailure?.(quarantineFailure.cause);
  }
  if (quarantineFailure) {
    // Revoke owners without a process-local latch that could outlive the durable decision.
    cacheAdmission.closeTerminalFailure(pathname, quarantineFailure);
    throw quarantineFailure;
  }
}

/** SQLite owns checkpoint exclusion; retirement joins the actual native handle. */
function retireNoxilStateDatabaseHandle(
  database: StateDatabaseHandle,
  retireAdmission = true,
  options?: NoxilStateDatabaseCloseOptions,
): void {
  // Retained native custody permits disposal after the caller loses admission.
  assertStateDatabaseBorrowersReleased(borrowers.get(database.db), database.path);
  const borrowedOwner = borrowers.get(database.db);
  try {
    const wasCached = cachedDatabases.get(database.path)?.db === database.db;
    if (retireAdmission) {
      asyncResources.invalidate(database.path);
    }
    const errors = closeNoxilStateDatabaseHandle(database, options);
    if (wasCached && retireAdmission) {
      try {
        notifyNoxilStateDatabaseClosed(database);
      } catch (error) {
        errors.push(error);
      }
    }
    throwSqliteLifecycleErrors(
      errors,
      `Noxil state database cleanup failed for ${database.path}.`,
    );
  } catch (error) {
    if (borrowedOwner) {
      retainStateDatabaseClose(database);
    }
    throw error;
  }
  if (borrowedOwner) {
    borrowedOwner.cleanupComplete = true;
    borrowers.delete(database.db);
  }
}

/** Cached and disposal-only handles at one path or physical identity; all handles without one. */
function stateDatabaseHandlesAt(pathname?: string, identity?: DatabasePathIdentity) {
  return [...new Set([...retainedDatabaseHandles.values(), ...cachedDatabases.values()])].filter(
    (database) =>
      pathname === undefined ||
      database.path === pathname ||
      (identity !== undefined && databaseIdentities.get(database.db)?.key === identity.key),
  );
}

/** Close cached and disposal-only handles, preserving independent cleanup failures. */
function retireNoxilStateDatabaseHandles(
  pathname?: string,
  options?: NoxilStateDatabaseCloseOptions,
  identity?: DatabasePathIdentity,
): boolean {
  const databases = stateDatabaseHandlesAt(pathname, identity);
  const errors: unknown[] = [];
  for (const database of databases) {
    try {
      retireNoxilStateDatabaseHandle(database, true, options);
    } catch (error) {
      errors.push(error);
    }
  }
  throwSqliteLifecycleErrors(errors, "Noxil state database cleanup failed.");
  return databases.length > 0;
}

export function closeNoxilStateDatabaseByPath(
  pathname: string,
  options?: NoxilStateDatabaseCloseOptions,
): boolean {
  return retireNoxilStateDatabaseHandles(
    resolveDatabasePath({ path: pathname }),
    options,
    asyncResources.identity(pathname),
  );
}

/** Seal after final release unless a read still borrows a handle; the next owner validates. */
export function sealNoxilStateDatabaseByPath(pathname: string): boolean {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  const identity = asyncResources.identity(pathname);
  if (
    stateDatabaseHandlesAt(resolvedPath, identity).some(
      (database) => borrowers.get(database.db)?.references.size,
    )
  ) {
    return false;
  }
  return retireNoxilStateDatabaseHandles(resolvedPath, undefined, identity);
}

export function closeNoxilStateDatabase(options?: NoxilStateDatabaseCloseOptions): void {
  retireNoxilStateDatabaseHandles(undefined, options);
}

/** Register a resource owner before it can admit any shared-state worker opens. */
export const registerNoxilStateDatabaseAsyncResource = asyncResources.register;

/** Close the admitted file or its canonical path, retaining first-creation identity getters. */
export function registerNoxilStatePathAsyncResource(
  admission: Pick<NoxilStateDatabaseReadAdmission, "identity">,
  close: () => Promise<void>,
): () => void {
  return registerNoxilStateDatabaseAsyncResource({
    close(identity) {
      if (
        !identity ||
        identity.key === admission.identity.key ||
        identity.canonicalPath === admission.identity.canonicalPath
      ) {
        return close();
      }
      return Promise.resolve();
    },
  });
}

/** Capture the canonical read generation before any asynchronous worker admission. */
export const captureNoxilStateDatabaseReadAdmission = asyncResources.capture;

export const captureNoxilStateIntegrityAdmission = asyncResources.integrity;

/** Bind worker-created storage to its captured admission without publishing a native handle. */
export function publishNoxilStateDatabaseWorkerAdmission(
  admission: NoxilStateDatabaseReadAdmission,
  preparedIdentity?: DatabasePathIdentity,
): void {
  if (preparedIdentity) {
    admission.assertCurrent();
  }
  asyncResources.publish(admission.databasePath, preparedIdentity);
  admission.assertCurrent();
  observeSqliteDatabaseAdmissionLocation(admission.databasePath, admission.identity);
}

/** Drain worker resources before native checkpoint/close at one exact path. */
export function closeNoxilStateDatabaseByPathAsync(
  pathname: string,
  options?: NoxilStateDatabaseCloseOptions,
): Promise<boolean> {
  const resolvedPath = resolveDatabasePath({ path: pathname });
  return asyncResources.close(resolvedPath, async (identity) => {
    await stopNoxilStateDatabaseMaintenance(resolvedPath, identity);
    return retireNoxilStateDatabaseHandles(resolvedPath, options, identity);
  });
}

/**
 * Drain worker-held connections at one path while its native owner stays open.
 * In WAL mode every idle connection holds a shared lock, so native exclusion needs this.
 */
export function closeNoxilStateDatabaseWorkersByPathAsync(pathname: string): Promise<boolean> {
  return asyncResources.close(resolveDatabasePath({ path: pathname }), () => false);
}

/** Orderly lifecycle close; synchronous close remains native/exit cleanup only. */
export async function closeNoxilStateDatabaseAsync(
  options?: NoxilStateDatabaseCloseOptions,
): Promise<void> {
  await asyncResources.close(undefined, async () => {
    await stopNoxilStateDatabaseMaintenance();
    return retireNoxilStateDatabaseHandles(undefined, options);
  });
}

/** The Gateway stop owner joins admitted native reads before mandatory custody retirement. */
export async function joinNoxilStateDatabaseBorrowers(): Promise<void> {
  await Promise.all(
    stateDatabaseHandlesAt().map((database) =>
      joinStateDatabaseBorrowersReleased(borrowers.get(database.db), database.path),
    ),
  );
}

/** Join native consumers and identity descriptors before transferring store custody. */
export async function releaseNoxilStateDatabaseCustody(): Promise<void> {
  await closeNoxilStateDatabaseAsync();
  retireSqliteDatabaseDescriptorCustody();
}

export function isNoxilStateDatabaseOpen(pathname?: string): boolean {
  if (pathname !== undefined) {
    return cachedDatabases.get(resolveDatabasePath({ path: pathname }))?.db.isOpen === true;
  }
  return Array.from(cachedDatabases.values()).some((database) => database.db.isOpen);
}

/**
 * Close shared state handles and clear terminal failure latches for test isolation.
 * Worker retirement continues after return; await closeNoxilStateDatabaseAsync()
 * before raw SQLite or file access to a database that workers have used.
 */
export function closeNoxilStateDatabaseForTest(): void {
  closeNoxilStateDatabase();
  terminalOpenLatch.clearAll();
}

/**
 * Owners that register with this cache must serve only the published lifecycle.
 * Every runtime chunk shares that lifecycle; only a retired module generation
 * (a re-evaluated test graph whose detached work outlived its file) can differ.
 */
export function assertPublishedNoxilStateDatabaseLifecycle(): void {
  if (readGlobalSingleton(STATE_DATABASE_LIFECYCLE_KEY) !== stateDatabaseLifecycle) {
    throw new Error(
      "Noxil state database lifecycle is retired; its owners cannot serve the published lifecycle",
    );
  }
}

/** Process-wide owner for cached shared-state handles and terminal open failures. */
export const noxilStateDatabaseCache = {
  assertNoxilStateDatabaseFreshOpenAllowedAtPath,
  assertNoxilStateDatabaseOpenAllowed,
  clearNoxilStateDatabaseOpenFailure,
  closeNoxilStateDatabase,
  closeNoxilStateDatabaseByPath,
  sealNoxilStateDatabaseByPath,
  closeNoxilStateDatabaseForTest,
  closeNoxilStateDatabaseHandle,
  closeUnpublishedNoxilStateDatabaseHandle,
  closeStaleCachedNoxilStateDatabase,
  evictCachedNoxilStateDatabase,
  evictNoxilStateDatabaseAfterCorruption,
  getCachedNoxilStateDatabase,
  // Identity only: re-enter retained transaction custody before ordinary access admission.
  peekNoxilStateDatabaseConnection: (pathname: string): EngineConnection | undefined =>
    cachedDatabases.get(resolveDatabasePath({ path: pathname }))?.db,
  withCachedNoxilStateDatabase,
  getNoxilStateDatabaseRecordedFailure: terminalOpenLatch.peek,
  getNoxilStateDatabaseIfOpenAtPath,
  getKnownNoxilStateDatabaseIdentity: asyncResources.knownIdentity,
  isNoxilStateDatabaseOpen,
  /** Only the exact published, open owner carries canonical schema readiness. */
  isNoxilStateDatabaseSchemaReady: (database: NoxilStateDatabase): boolean =>
    cachedDatabases.get(database.path) === database && database.db.isOpen,
  publishNoxilStateDatabase,
  recordNoxilStateDatabaseOpenFailure,
  recordNoxilStateDatabaseLifecycleOpenError,
  async reconcileFailedWorkerAdmission(
    admission: NoxilStateDatabaseReadAdmission,
  ): Promise<void> {
    await asyncResources.retireChangedAdmission(admission);
    admission.assertCurrent();
  },
  touchStateDatabase,
};

/** Offline removal drains local work and refuses an active native SQLite owner. */
export async function prepareNoxilStateDatabaseRemoval(
  pathname: string,
  assertOwnerCurrent: () => void,
) {
  const databasePath = resolveDatabasePath({ path: pathname });
  const maintenance = getNoxilDatabaseMaintenanceScope();
  if (!maintenance?.ownsSchemaMaintenance) {
    throw new Error("State removal requires the installation's maintenance owner");
  }
  maintenance.assertAdmission();
  const releaseAdmission = asyncResources.holdExclusion(databasePath);
  try {
    await closeNoxilStateDatabaseByPathAsync(databasePath);
    maintenance.assertOwnerCurrent();
    retainSqliteDatabaseRemovalExclusion(databasePath, maintenance);
    maintenance.assertOwnerCurrent();
  } catch (error) {
    releaseAdmission();
    throw error;
  }
  let active = true;
  return {
    assertCurrent() {
      if (!active) {
        throw new Error("State removal admission has been released");
      }
      assertOwnerCurrent();
    },
    release() {
      if (active) {
        active = false;
        releaseAdmission();
      }
    },
  };
}
