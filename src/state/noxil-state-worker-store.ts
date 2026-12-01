import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import type { SqliteWorkerStateContext } from "../infra/sqlite-worker-state-context.js";
import { runPluginSharedStateWork } from "../plugins/plugin-shared-state-admission.js";
import {
  getNoxilStateDatabaseTerminalFailureAsync,
  recordNoxilStateDatabaseOpenFailure,
  noxilStateDatabaseCache,
} from "./noxil-state-db-cache.js";
import { findNoxilStateDatabaseFailure } from "./noxil-state-db-failure.js";
import type { NoxilDatabaseMaintenanceScope } from "./noxil-state-maintenance-context.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";
import type {
  NoxilStateWorkerOperations,
  NoxilStateWorkerOperationOptions as OperationOptions,
} from "./noxil-state-worker-contract.js";
import { hydrateNoxilStateWorkerError } from "./noxil-state-worker-error.js";
import {
  retainNoxilStateWorkerLease,
  type NoxilStateWorkerLease,
} from "./noxil-state-worker-lease.js";
import {
  runWithCapturedWorkerContext,
  runWithNoxilStateWorkerStore,
} from "./noxil-state-worker-operation.js";
import { getNoxilStateWorkerOwner as owner } from "./noxil-state-worker-owner.js";
import type { DomainScope } from "./noxil-state-worker-store.types.js";

export type { NoxilStateWorkerLease } from "./noxil-state-worker-lease.js";

/** Retired cleanup uses the retained owner's backend without renewing read admission. */
export function openNoxilStateWorkerCleanupStore(
  databasePath: string,
  context: SqliteWorkerStateContext,
  assertOwned: () => void,
  identity: DatabasePathIdentity,
  maintenanceScope?: NoxilDatabaseMaintenanceScope,
) {
  return owner().openCleanup(databasePath, context, assertOwned, identity, maintenanceScope);
}

export async function executeNoxilStateWorker<Key extends keyof NoxilStateWorkerOperations>(
  context: NoxilStateWorkerContext,
  command: { type: Key; input: NoxilStateWorkerOperations[Key]["input"] },
): Promise<NoxilStateWorkerOperations[Key]["output"]> {
  const result = await runNoxilStateWorkerOperation(context, (scope) => scope.execute(command));
  context.admission.assertCurrent();
  return result;
}

/** Retain the canonical actor for capture callbacks and their terminal writes. */
export function createNoxilStateWorkerLease(
  context: NoxilStateWorkerContext,
  finalize?: (scope: DomainScope) => Promise<void>,
  onNativeLost?: () => void,
): NoxilStateWorkerLease {
  return retainNoxilStateWorkerLease(
    context,
    {
      open: (captured) => owner().open(captured),
      retainOperation: (store, listener) => owner().retainOperation(store, listener),
    },
    finalize,
    onNativeLost,
  );
}

/** Retain the actor through its durable result and main-process reconciliation. */
export function runNoxilStateWorkerOperation<T>(
  context: NoxilStateWorkerContext,
  operation: (scope: DomainScope) => Promise<T>,
  options?: OperationOptions & { existingOnly?: false },
): Promise<T>;
export function runNoxilStateWorkerOperation<T>(
  context: NoxilStateWorkerContext,
  operation: (scope: DomainScope) => Promise<T>,
  options: OperationOptions & { existingOnly: boolean },
): Promise<T | undefined>;
export async function runNoxilStateWorkerOperation<T>(
  context: NoxilStateWorkerContext,
  operation: (scope: DomainScope) => Promise<T>,
  options?: OperationOptions,
): Promise<T | undefined> {
  return runPluginSharedStateWork(() =>
    runWithCapturedWorkerContext(context, async () => {
      try {
        options?.signal?.throwIfAborted();
        context.admission.assertCurrent();
        options?.assertCurrent?.();
        const failure = await getNoxilStateDatabaseTerminalFailureAsync(
          context,
          options?.signal,
        );
        if (failure) {
          throw failure;
        }
        context.admission.assertCurrent();
        options?.assertCurrent?.();
        const store = await owner().open(context, options);
        if (!store) {
          options?.signal?.throwIfAborted();
          context.admission.assertCurrent();
          if (options?.existingOnly) {
            return undefined;
          }
          throw new Error("Canonical shared-state worker did not open its database");
        }
        const releaseOperation = owner().retainOperation(store);
        try {
          options?.signal?.throwIfAborted();
          context.admission.assertCurrent();
          options?.assertCurrent?.();
          return await runWithNoxilStateWorkerStore(
            store,
            context,
            operation,
            options?.assertCurrent,
            options?.createAdmission,
            options?.signal,
          );
        } finally {
          // The owner observes retirement; other clients may await this operation's result.
          void releaseOperation();
        }
      } catch (error) {
        const hydrated = hydrateNoxilStateWorkerError(error);
        const failure = findNoxilStateDatabaseFailure(hydrated, context.admission.databasePath);
        if (
          failure &&
          !noxilStateDatabaseCache.getNoxilStateDatabaseRecordedFailure(
            context.admission.databasePath,
          )
        ) {
          try {
            context.admission.assertCurrent();
          } catch {
            // A retired generation cannot publish a refusal against its replacement.
            throw hydrated;
          }
          recordNoxilStateDatabaseOpenFailure(context.admission.databasePath, failure);
        }
        throw hydrated;
      }
    }),
  );
}
