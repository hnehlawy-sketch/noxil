import { AsyncLocalStorage } from "node:async_hooks";
import { lstatSync } from "node:fs";
import { isMainThread } from "node:worker_threads";
import { isPromiseLike } from "@noxil/normalization-core/promise-like";
import { withEngineStoreAdmission } from "../infra/database-engine/admission-scope.js";
import { hasErrnoCode } from "../infra/errno.js";
import { SqliteCoordinatorError } from "../infra/sqlite-lifecycle-errors.js";
import { hasVerifiedLiveSqliteOwner } from "../infra/sqlite-live-owner.js";
import { retainSnapshotWork } from "../infra/sqlite-readonly-location-cleanup.js";
import {
  prepareSqliteReadOnlyLocation,
  prepareSqliteReadOnlyLocationSync,
} from "../infra/sqlite-snapshot-source.js";
import { isUpdateRehearsalPrivateDatabase } from "../infra/update-rehearsal-paths.js";
import { runPluginSharedStateWork } from "../plugins/plugin-shared-state-admission.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { resolveGlobalSingleton } from "../shared/global-singleton.js";
import {
  artifactPreservingReads,
  isLiveStateRead,
  isArtifactPreservingStateRead,
  withArtifactPreservingStateReads,
} from "./artifact-preserving-state-reads.js";
import {
  captureNoxilStateDatabaseReadAdmission,
  noxilStateDatabaseCache,
} from "./noxil-state-db-cache.js";
import { readAdmittedStateContentVersion } from "./noxil-state-db-content-version.js";
import type {
  NoxilStateDatabaseOptions,
  NoxilStateSchemaReadAdmission,
} from "./noxil-state-db-contract.js";
import { assertStateFileSnapshotAllowed, isStatePostgres } from "./noxil-state-db-engine.js";
import {
  assertStateReadSchema,
  openNoxilStateReadOnlyLocation,
  withNoxilStateReadOnlyLocation,
} from "./noxil-state-db-read-connection.js";
import {
  withCachedNoxilStateDatabaseReadOnly,
  withMaintenanceNoxilStateDatabaseReadOnly,
  type ReusedNoxilStateReadOnlyDatabase,
} from "./noxil-state-db-readonly-reuse.js";
import { isExistingNoxilStateSchema } from "./noxil-state-db-schema-policy.js";
import { existingPathOrUndefined, resolveDatabasePath } from "./noxil-state-db.paths.js";
import {
  getNoxilDatabaseMaintenanceScope,
  hasAdmittedMaintenanceLiveAuthorityReads,
} from "./noxil-state-maintenance-context.js";
import { postgresStateReadSnapshot } from "./noxil-state-postgres-snapshot-context.js";
import {
  isStateReadReply,
  startNoxilStateReadOperation,
  type NoxilStateReadCompletion,
  type StateReadReply,
} from "./noxil-state-read-operation.js";
import {
  assertRetainedReadScopeAdmission,
  bindRetainedReadScope,
  createRetainedReadScope,
  readRetainedStateSnapshot,
  runRetainedReadScope,
  runSynchronousReadScope,
} from "./noxil-state-read-scope.js";
import { prepareNoxilStateReadSnapshotSource } from "./noxil-state-read-snapshot-source.js";
import type {
  NoxilStateReadReceipt,
  NoxilStateReadOptions,
  NoxilStateReadCommand,
  NoxilStateReadOnlyDatabase,
  StateReadScopeOptions,
  RetainedReadScope,
  NoxilStateReadSnapshotScope,
} from "./noxil-state-read.types.js";
import { captureNoxilStateReadWorkerContext } from "./noxil-state-worker-context.js";

export { isArtifactPreservingStateRead, withArtifactPreservingStateReads };

const REUSE_IMAGE = { reuse: true } as const;
const disposableStateReads = resolveGlobalSingleton(
  Symbol.for("noxil.disposableStateReads"),
  () => new AsyncLocalStorage<RetainedReadScope[]>(),
);

const stateSnapshotReads = resolveGlobalSingleton(
  Symbol.for("noxil.stateSnapshotReads"),
  () => new AsyncLocalStorage<NoxilStateReadSnapshotScope>(),
);

function exitStateReadSnapshot<T>(operation: () => T): T {
  return stateSnapshotReads.exit(() => postgresStateReadSnapshot.exit(operation));
}

function resolveStateReadCallerSignal(): AbortSignal | undefined {
  const signal = getAsyncWorkSignal();
  const snapshot = stateSnapshotReads.getStore();
  // Snapshot drainage closes physical custody; only the caller can cancel an admitted read.
  return snapshot && signal === snapshot.work.signal ? snapshot.callerSignal : signal;
}

/** Scope membership must not materialize private bytes just to select a reader/cache. */
export function hasActiveNoxilStateDatabaseReadSnapshot(
  options: NoxilStateDatabaseOptions = {},
): boolean {
  const current = stateSnapshotReads.getStore();
  return current?.active === true && current.path === resolveNoxilStateReadPath(options);
}

/** Selected live or private source within the enclosing read admission. */
export function getActiveNoxilStateDatabaseReadSnapshot(
  options: NoxilStateDatabaseOptions = {},
): Readonly<{ location: string }> | undefined {
  const current = stateSnapshotReads.getStore();
  return current?.path === resolveNoxilStateReadPath(options) ? current.readSource() : undefined;
}

/** Prepare lazy snapshot bytes without blocking asynchronous discovery callers. */
export async function getActiveNoxilStateDatabaseReadSnapshotAsync(
  options: NoxilStateDatabaseOptions = {},
): Promise<Readonly<{ location: string }> | undefined> {
  const current = stateSnapshotReads.getStore();
  if (current?.path !== resolveNoxilStateReadPath(options)) {
    return undefined;
  }
  // Retain preparation through cancellation/drainage, then recheck read admission
  // before publishing the same identity used by synchronous readers.
  return current.work.track(async () => {
    await current.prepareSource?.();
    resolveStateReadCallerSignal()?.throwIfAborted();
    return getActiveNoxilStateDatabaseReadSnapshot(options);
  });
}

/** Fork only bytes already owned by this matching report, retaining it until the child settles. */
export async function forkActiveNoxilStateDatabaseReadSnapshot(
  options: NoxilStateDatabaseOptions = {},
) {
  const pathname = resolveNoxilStateReadPath(options);
  const current = stateSnapshotReads.getStore();
  if (current?.path !== pathname) {
    return undefined;
  }
  assertRetainedReadScopeAdmission(pathname, [current]);
  const signal = resolveStateReadCallerSignal();
  signal?.throwIfAborted();
  return current.work.track(() => current.forkSource(signal));
}

/** Retain private inspection bytes or live read admission without redirecting writers. */
export async function withNoxilStateDatabaseReadSnapshot<T>(
  operation: () => Promise<T>,
  options: StateReadScopeOptions = {},
): Promise<T> {
  const inheritedSignal = resolveStateReadCallerSignal();
  const callerSignal =
    options.signal && inheritedSignal
      ? AbortSignal.any([options.signal, inheritedSignal])
      : (options.signal ?? inheritedSignal);
  callerSignal?.throwIfAborted();
  const postgres = isStatePostgres();
  const pathname = resolveNoxilStateReadPath(options);
  const current = stateSnapshotReads.getStore();
  if (current?.active && current.path === pathname) {
    return await operation();
  }
  const maintenance = getNoxilDatabaseMaintenanceScope();
  const live =
    isLiveStateRead() ||
    Boolean(maintenance && hasAdmittedMaintenanceLiveAuthorityReads(maintenance, pathname)) ||
    (options.preferLiveOwner === true &&
      !postgres &&
      hasVerifiedLiveSqliteOwner(pathname, { unknownOwner: "return-false" }));
  const lazy = options.lazy === true && !postgres && !live;
  if (!lazy && !existingPathOrUndefined(pathname)) {
    return await operation();
  }
  const env = options.env ?? process.env;
  const controller = new AbortController();
  let closeSnapshotWork: ((reason: unknown) => void) | undefined;
  const run = async () => {
    const source = await prepareNoxilStateReadSnapshotSource({
      pathname,
      env,
      postgres,
      lazy,
      controller,
      callerSignal,
      admissionTimeoutMs: options.admissionTimeoutMs,
      allowStartupRollbackRecovery: options.allowStartupRollbackRecovery === true,
      live,
    });
    let readSucceeded = false;
    const snapshot = Object.assign(
      createRetainedReadScope(pathname, source.identity, () => source.cleanup(readSucceeded)),
      {
        readSource: source.readSource,
        prepareSource: source.prepareSource,
        forkSource: source.forkSource,
        recoverRollbackJournal: source.recoverRollbackJournal,
        env,
        callerSignal,
      },
    );
    const bind = () => stateSnapshotReads.run(snapshot, () => bindRetainedReadScope(snapshot));
    const lifecycle = source.postgresSnapshot
      ? postgresStateReadSnapshot.run({ path: pathname, snapshot: source.postgresSnapshot }, bind)
      : bind();
    closeSnapshotWork = lifecycle.abort;
    const closeFromCaller = () => lifecycle.abort(callerSignal?.reason);
    callerSignal?.addEventListener("abort", closeFromCaller, { once: true });
    if (callerSignal?.aborted) {
      closeFromCaller();
    }
    try {
      return await lifecycle.run(async () => {
        controller.signal.throwIfAborted();
        source.assertCurrent();
        const result = await operation();
        readSucceeded = true;
        return result;
      });
    } finally {
      callerSignal?.removeEventListener("abort", closeFromCaller);
    }
  };
  return await retainSnapshotWork(run(), () => {
    controller.abort(new Error("Shared-state snapshot admission closed"));
    closeSnapshotWork?.(controller.signal.reason);
  });
}

/** Startup calls this only after validating config and its current live-owner guard. */
export function recoverNoxilStateRollbackJournalForStartup(
  options: NoxilStateDatabaseOptions = {},
): void {
  const pathname = resolveNoxilStateReadPath(options);
  const current = stateSnapshotReads.getStore();
  if (current?.path === pathname) {
    assertRetainedReadScopeAdmission(pathname, [current]);
    current.recoverRollbackJournal();
  }
}

/** The caller owns this private database and removes its files after the scope closes. */
export async function withDisposableNoxilStateReads<T>(
  pathname: string,
  operation: () => Promise<T>,
): Promise<T> {
  const resolvedPath = resolveNoxilStateReadPath({ path: pathname });
  const scope = createRetainedReadScope(
    resolvedPath,
    captureNoxilStateDatabaseReadAdmission(resolvedPath).identity,
  );
  return await runRetainedReadScope(scope, () =>
    disposableStateReads.run([...(disposableStateReads.getStore() ?? []), scope], operation),
  );
}

function requiresArtifactPreservingSnapshot(pathname: string): boolean {
  // PostgreSQL reads use the admitted connection's read-only transaction, never a copied anchor.
  if (isStatePostgres() || isLiveStateRead()) {
    return false;
  }
  const maintenance = getNoxilDatabaseMaintenanceScope();
  // Doctor already owns this source and admitted native reads after its backup boundary.
  if (maintenance && hasAdmittedMaintenanceLiveAuthorityReads(maintenance, pathname)) {
    return false;
  }
  // Live owners already hold the WAL family; explicit snapshots select their own source.
  const required =
    isArtifactPreservingStateRead("shared", pathname) &&
    !isUpdateRehearsalPrivateDatabase(pathname, process.env) &&
    !disposableStateReads.getStore()?.some((scope) => scope.active && scope.path === pathname) &&
    !hasVerifiedLiveSqliteOwner(pathname, { unknownOwner: "return-false" });
  if (required) {
    assertStateFileSnapshotAllowed();
  }
  return required;
}

type ScopedRead = ReturnType<typeof openNoxilStateReadOnlyLocation>;
const synchronousReadSnapshots = resolveGlobalSingleton(
  Symbol.for("noxil.synchronousStateReadSnapshots"),
  (): { current: Map<string, ScopedRead> | undefined; currentAuthorityPath?: string } => ({
    current: undefined,
  }),
);

/** One synchronous metadata operation shares private bytes, never later admission reads. */
export function withSynchronousArtifactPreservingStateSnapshot<T>(
  operation: () => T,
  options?: { current?: NoxilStateDatabaseOptions },
): T {
  if (options?.current) {
    // Check inherited admission before selecting fresh bytes for this assertion.
    const pathname = resolveNoxilStateReadPath(options.current);
    const inherited = synchronousReadSnapshots.current;
    const inheritedAuthority = synchronousReadSnapshots.currentAuthorityPath;
    if (inherited && inheritedAuthority === pathname) {
      // A composite assertion already selected fresh bytes for this database.
      return operation();
    }
    return exitStateReadSnapshot(() => {
      synchronousReadSnapshots.current = undefined;
      synchronousReadSnapshots.currentAuthorityPath = pathname;
      try {
        return withArtifactPreservingStateReads(() =>
          withSynchronousArtifactPreservingStateSnapshot(operation),
        );
      } finally {
        synchronousReadSnapshots.current = inherited;
        synchronousReadSnapshots.currentAuthorityPath = inheritedAuthority;
      }
    });
  }
  if (!isArtifactPreservingStateRead() || synchronousReadSnapshots.current) {
    return operation();
  }
  const readers = new Map<string, ScopedRead>();
  synchronousReadSnapshots.current = readers;
  return runSynchronousReadScope(
    {
      readers,
      leave: () => {
        synchronousReadSnapshots.current = undefined;
      },
    },
    operation,
  );
}

export function resolveNoxilStateReadPath(options: NoxilStateDatabaseOptions): string {
  const pathname = resolveDatabasePath(options);
  assertNoxilStateReadPathCurrent(pathname);
  return pathname;
}

/** Prepared paths still honor the invoking reader and schema owner's live admission. */
export function assertNoxilStateReadPathCurrent(pathname: string): void {
  const snapshot = stateSnapshotReads.getStore();
  const disposable = disposableStateReads.getStore();
  if (snapshot || disposable?.length) {
    assertRetainedReadScopeAdmission(pathname, [snapshot, ...(disposable ?? [])]);
  }
  isExistingNoxilStateSchema(pathname);
}

function withNoxilStateDatabaseReadOnlyIfOpen<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  pathname: string,
  currentAuthority = false,
): ReusedNoxilStateReadOnlyDatabase<T> {
  const snapshot = stateSnapshotReads.getStore();
  if (snapshot?.active && snapshot.path === pathname) {
    noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(
      pathname,
      snapshot.env,
    );
    const source = snapshot.readSource();
    if (source) {
      return { reused: true, value: readRetainedStateSnapshot(snapshot, source, operation) };
    }
  }
  if (
    (isArtifactPreservingStateRead("agent", pathname) &&
      (requiresArtifactPreservingSnapshot(pathname) ||
        isUpdateRehearsalPrivateDatabase(pathname, process.env))) ||
    (isStatePostgres() && !currentAuthority)
  ) {
    return { reused: false };
  }
  return withCachedNoxilStateDatabaseReadOnly(
    operation,
    pathname,
    currentAuthority || synchronousReadSnapshots.currentAuthorityPath === pathname,
  );
}

function withFreshNoxilStateDatabaseReadOnly<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions,
  pathname: string,
): T {
  const env = options.env ?? process.env;
  noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
  if (synchronousReadSnapshots.currentAuthorityPath === pathname) {
    const maintained = withMaintenanceNoxilStateDatabaseReadOnly(operation, pathname);
    if (maintained.reused) {
      return maintained.value;
    }
  }
  // Offline snapshots preserve source sidecars and caller-held locks.
  // One image per synchronous scope avoids mixed reads; later scopes see later commits.
  const readers = synchronousReadSnapshots.current;
  if (readers && requiresArtifactPreservingSnapshot(pathname)) {
    let opened = readers.get(pathname);
    if (!opened) {
      opened = openNoxilStateReadOnlyLocation(
        pathname,
        prepareSqliteReadOnlyLocationSync(pathname, undefined, REUSE_IMAGE),
      );
      readers.set(pathname, opened);
    }
    assertStateReadSchema(opened.database.db, pathname);
    const result = operation(opened.database);
    if (isPromiseLike(result)) {
      throw new SqliteCoordinatorError("SQLite metadata snapshot read must remain synchronous");
    }
    return result;
  }
  const prepared = requiresArtifactPreservingSnapshot(pathname)
    ? prepareSqliteReadOnlyLocationSync(pathname, undefined, REUSE_IMAGE)
    : undefined;
  // Maintenance must release readers before replacing store files.
  return withNoxilStateReadOnlyLocation(
    operation,
    pathname,
    prepared ?? pathname,
    undefined,
    undefined,
    undefined,
    !isMainThread && !getNoxilDatabaseMaintenanceScope(),
  );
}

/** Read shared state without joining writers; admission inherits artifact preservation. */
export function withNoxilStateDatabaseReadOnly<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions = {},
): T {
  const pathname = resolveNoxilStateReadPath(options);
  // Reusing a handle this process already holds keeps row loops cheap: opening
  // and closing a connection per call made shared-state reads scale with row
  // count. An in-flight transaction is skipped so callers never observe
  // uncommitted rows a fresh read-only connection could not have seen.
  if (synchronousReadSnapshots.current?.has(pathname)) {
    return withFreshNoxilStateDatabaseReadOnly(operation, options, pathname);
  }
  const reused = withNoxilStateDatabaseReadOnlyIfOpen(operation, pathname);
  if (reused.reused) {
    return reused.value;
  }
  return withFreshNoxilStateDatabaseReadOnly(operation, options, pathname);
}

/** A missing pathname is not absence while this read owner can serve retained state. */
export function isNoxilStateDatabaseDefinitelyAbsent(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  try {
    const pathname = resolveNoxilStateReadPath({ env });
    const snapshot = stateSnapshotReads.getStore();
    if (
      synchronousReadSnapshots.current?.has(pathname) ||
      (snapshot?.active && snapshot.path === pathname && snapshot.readSource()) ||
      noxilStateDatabaseCache.getCachedNoxilStateDatabase(pathname)?.db.isOpen
    ) {
      return false;
    }
    try {
      lstatSync(pathname);
      return false;
    } catch (error) {
      return hasErrnoCode(error, "ENOENT");
    }
  } catch {
    // Unknown availability retains the normal reader's admission and error behavior.
    return false;
  }
}

/** Read existing shared state while preserving non-missing filesystem failures. */
export function withExistingNoxilStateDatabaseReadOnly<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions = {},
): T | undefined {
  const pathname = resolveNoxilStateReadPath(options);
  if (synchronousReadSnapshots.current?.has(pathname)) {
    return withFreshNoxilStateDatabaseReadOnly(operation, options, pathname);
  }
  const reused = withNoxilStateDatabaseReadOnlyIfOpen(operation, pathname);
  if (reused.reused) {
    return reused.value;
  }
  const existingPath = existingPathOrUndefined(pathname);
  return existingPath === undefined
    ? undefined
    : withFreshNoxilStateDatabaseReadOnly(operation, options, existingPath);
}

/**
 * Adopts a command whose producer owns its data until completion. Capture borrowed mutable
 * inputs at that producer, before calling or yielding. Reads otherwise observe committed state.
 */
export function executeExistingNoxilStateRead<Command extends NoxilStateReadCommand>(
  options: NoxilStateDatabaseOptions,
  command: Command,
  readOptions: NoxilStateReadOptions = {},
): Promise<StateReadReply<Command["type"]> | undefined> {
  const type = command.type;
  const { context, current, live, mapError } = readOptions;
  const receipt: NoxilStateReadReceipt = { phase: "before-read" };
  let completion: NoxilStateReadCompletion;
  try {
    context?.admission.assertCurrent();
    const execute = () => startRetainedNoxilStateRead(options, command, receipt, readOptions);
    // Active writer observations use the retained worker connection, not a new
    // artifact-preserving copy. Admission and canonical close still own it.
    const read = live
      ? () => artifactPreservingReads.run(false, () => exitStateReadSnapshot(execute))
      : current
        ? () => exitStateReadSnapshot(execute)
        : execute;
    completion = runPluginSharedStateWork(() =>
      context?.runInCapturedSchemaScope ? context.runInCapturedSchemaScope(read) : read(),
    );
  } catch (error) {
    throw mapError ? mapError(error, receipt.phase) : error;
  }
  return completion.then((reply) => {
    if (!reply || isStateReadReply(reply, type)) {
      return reply;
    }
    throw new Error(`Unexpected shared-state read reply for ${type}`);
  });
}

function startRetainedNoxilStateRead(
  options: NoxilStateDatabaseOptions,
  command: NoxilStateReadCommand,
  receipt: NoxilStateReadReceipt,
  {
    context: capturedContext,
    signal,
    current,
    live,
    mapError,
    preferIndependentWarmRead,
    snapshotPreparation,
    onChunk,
    onChunkAsync,
  }: NoxilStateReadOptions,
): NoxilStateReadCompletion {
  const currentRead = current || live;
  const pathname = resolveNoxilStateReadPath(options);
  const inherited = stateSnapshotReads.getStore();
  const snapshot = inherited?.active && inherited.path === pathname ? inherited : undefined;
  const scopes: RetainedReadScope[] = [
    ...(snapshot ? [snapshot] : []),
    ...(disposableStateReads.getStore() ?? []).filter(
      (scope) => scope.active && scope.path === pathname,
    ),
  ];
  const env = snapshot?.env ?? options.env;
  const context = capturedContext ?? captureNoxilStateReadWorkerContext({ path: pathname, env });
  if (capturedContext) {
    if (context.admission.databasePath !== pathname) {
      throw new Error("Shared-state read context does not match its selected source");
    }
    context.maintenanceScope?.assertAdmission();
    context.admission.assertCurrent();
  }
  const preserveArtifacts = requiresArtifactPreservingSnapshot(pathname);
  const controller = new AbortController();
  // Inspection inherits its deadline; ordinary background reads own explicit cancellation.
  const callerSignal =
    signal ??
    (isArtifactPreservingStateRead() ? resolveStateReadCallerSignal() : snapshot?.callerSignal);
  const readSignal = callerSignal
    ? AbortSignal.any([callerSignal, controller.signal])
    : controller.signal;
  const run = () => {
    const inheritedSource = currentRead
      ? undefined
      : synchronousReadSnapshots.current?.get(pathname)?.snapshotSource?.retain();
    const start = () =>
      startNoxilStateReadOperation(command, {
        pathname,
        snapshot: inheritedSource ?? snapshot?.readSource(),
        scopes,
        context,
        preserveArtifacts,
        preferIndependentWarmRead,
        snapshotPreparation,
        onChunk,
        onChunkAsync,
        controller,
        signal: readSignal,
        callerSignal,
        receipt,
        mapError,
      });
    if (snapshot?.prepareSource && !inheritedSource) {
      readSignal.throwIfAborted();
      return snapshot.prepareSource().then(
        () => {
          if (readSignal.aborted) {
            throw mapError ? mapError(readSignal.reason, receipt.phase) : readSignal.reason;
          }
          return start();
        },
        (error: unknown) => {
          throw mapError ? mapError(error, receipt.phase) : error;
        },
      );
    }
    return start();
  };
  // Enter the same frames as tracked async work, but keep its retained result independent
  // of the bookkeeping promises used by scope drains.
  const tracked = scopes.reduceRight<() => NoxilStateReadCompletion>(
    (operation, scope) => () =>
      scope.work.run(() => {
        const completion = operation();
        void scope.work.track(() => completion).catch(() => undefined);
        return completion;
      }),
    run,
  );
  const maintenance = context.maintenanceScope;
  let completion: NoxilStateReadCompletion | undefined;
  if (maintenance) {
    // Maintenance keeps this captured frame active until the callback's Promise settles.
    void maintenance.run(() => {
      const accepted = tracked();
      completion = accepted;
      return accepted;
    });
  } else {
    completion = tracked();
  }
  if (!completion) {
    throw new Error("Shared-state read maintenance scope did not start its operation");
  }
  void retainSnapshotWork(completion, () =>
    controller.abort(new Error("Shared-state read admission closed")),
  );
  return completion;
}

/** Read existing shared state without creating or updating its SQLite sidecars. */
export function withExistingNoxilStateDatabaseArtifactPreservingReadOnly<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions = {},
  openStateSchemaReadAdmission?: NoxilStateSchemaReadAdmission,
): T | undefined {
  if (openStateSchemaReadAdmission) {
    return withExistingNoxilStateDatabaseCurrentReadOnly(
      operation,
      options,
      openStateSchemaReadAdmission,
    );
  }
  return withArtifactPreservingStateReads(() =>
    withExistingNoxilStateDatabaseReadOnly(operation, options),
  );
}

/** Publication guards need current rows, never an inherited discovery snapshot. */
export function withExistingNoxilStateDatabaseCurrentReadOnly<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions & {
    /** Existing host mutation guards may read natively outside worker admission grants. */
    allowNativeRead?: true;
  } = {},
  openStateSchemaReadAdmission?: NoxilStateSchemaReadAdmission,
): T | undefined {
  const pathname = resolveNoxilStateReadPath(options);
  return exitStateReadSnapshot(() => {
    // Maintenance admission belongs to a fresh private reader, never a cached writer.
    if (!openStateSchemaReadAdmission) {
      const reused = withNoxilStateDatabaseReadOnlyIfOpen(operation, pathname, true);
      if (reused.reused) {
        return reused.value;
      }
    }
    if (existingPathOrUndefined(pathname) === undefined) {
      return undefined;
    }
    noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(
      pathname,
      options.env ?? process.env,
    );
    const directRead =
      (isStatePostgres() || options.allowNativeRead || isLiveStateRead()) &&
      (!isArtifactPreservingStateRead() || isLiveStateRead()) &&
      // Admission still gets a fresh reader. Host guards repeat throughout an
      // update, so they must not copy the whole database for each check.
      (!openStateSchemaReadAdmission || options.allowNativeRead === true);
    if (!directRead) {
      assertStateFileSnapshotAllowed();
    }
    return withNoxilStateReadOnlyLocation(
      operation,
      pathname,
      directRead ? pathname : prepareSqliteReadOnlyLocationSync(pathname, undefined, REUSE_IMAGE),
      openStateSchemaReadAdmission,
    );
  });
}

/** Preserve source artifacts while allowing the caller to progress during snapshot preparation. */
export function withExistingNoxilStateDatabaseArtifactPreservingReadOnlyAsync<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions = {},
): Promise<T | undefined> {
  return withArtifactPreservingStateReads(async () => {
    const pathname = resolveNoxilStateReadPath(options);
    const snapshot = stateSnapshotReads.getStore();
    if (snapshot?.path === pathname && snapshot.prepareSource && !isStatePostgres()) {
      return snapshot.work.track(async () => {
        await snapshot.prepareSource!();
        resolveStateReadCallerSignal()?.throwIfAborted();
        const reused = withEngineStoreAdmission(() =>
          withNoxilStateDatabaseReadOnlyIfOpen(operation, pathname),
        );
        return reused.reused ? reused.value : undefined;
      });
    }
    const reused = withEngineStoreAdmission(() =>
      withNoxilStateDatabaseReadOnlyIfOpen(operation, pathname),
    );
    if (reused.reused) {
      return reused.value;
    }
    if (existingPathOrUndefined(pathname) === undefined) {
      return undefined;
    }
    const env = options.env ?? process.env;
    noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
    if (!requiresArtifactPreservingSnapshot(pathname)) {
      return withEngineStoreAdmission(() =>
        withNoxilStateReadOnlyLocation(operation, pathname, pathname),
      );
    }
    const prepared = await prepareSqliteReadOnlyLocation(pathname, {
      preserveSourceArtifacts: true,
      reuse: true,
    });
    try {
      // Verification can quarantine the live path while the snapshot child is running.
      noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
    } catch (error) {
      prepared.cleanup();
      throw error;
    }
    return withEngineStoreAdmission(() =>
      withNoxilStateReadOnlyLocation(operation, pathname, prepared),
    );
  });
}

export function readCurrentNoxilStateDatabaseContentVersion(
  options: NoxilStateDatabaseOptions = {},
): string | undefined {
  const pathname = resolveNoxilStateReadPath(options);
  const env = options.env ?? process.env;
  return exitStateReadSnapshot(() => readAdmittedStateContentVersion(pathname, env));
}

/** Current guards leave discovery snapshots after validating their inherited read admission. */
export function withCurrentNoxilStateReadScope<T>(
  options: NoxilStateDatabaseOptions,
  operation: (pathname: string) => T,
): T {
  const pathname = resolveNoxilStateReadPath(options);
  return exitStateReadSnapshot(() => operation(pathname));
}
