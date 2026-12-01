import type { NoxilStateWorkerLeaseContext } from "./noxil-state-lease-context.js";
import {
  withNoxilStateLeaseWorkerAdmission,
  withNoxilStateLeasesWorkerAdmission,
  type NoxilStateLeaseWorkerAuthority,
} from "./noxil-state-lease-worker-owner.js";
import { prepareNoxilStateLeaseStorageRuntime } from "./noxil-state-lease-worker-storage.js";
import type { NoxilStateLeaseIdentity } from "./noxil-state-lease.types.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";
import type { DomainScope } from "./noxil-state-worker-store.types.js";

/** Both importers must resolve their transport before package replacement. */
export async function prepareNoxilStateLeaseWorkerRuntime(): Promise<void> {
  await Promise.all([
    prepareNoxilStateLeaseStorageRuntime(),
    import("./noxil-state-worker-store.js"),
  ]);
}

/** Retain the actual lease until every admitted worker transaction has settled. */
export function runWithNoxilStateLeaseWorker<T>(
  lease: NoxilStateWorkerLeaseContext,
  context: NoxilStateWorkerContext,
  operation: (scope: DomainScope, identity: NoxilStateLeaseIdentity) => Promise<T>,
  authority?: NoxilStateLeaseWorkerAuthority,
): Promise<T> {
  return withNoxilStateLeaseWorkerAdmission(
    lease,
    context.admission.databasePath,
    async (admission) => {
      const { runNoxilStateWorkerOperation } = await import("./noxil-state-worker-store.js");
      return runNoxilStateWorkerOperation(
        context,
        (scope) => operation(scope, admission.identity),
        {
          assertCurrent: admission.assertCurrent,
          createAdmission: admission.createAdmission,
          signal: authority?.signal,
        },
      );
    },
    authority,
  );
}

/** Share one actor operation while every original lease retains its native settlement. */
export function runWithNoxilStateLeasesWorker<T>(
  leases: readonly NoxilStateWorkerLeaseContext[],
  context: NoxilStateWorkerContext,
  operation: (scope: DomainScope, identities: readonly NoxilStateLeaseIdentity[]) => Promise<T>,
  authority?: NoxilStateLeaseWorkerAuthority,
): Promise<T> {
  return withNoxilStateLeasesWorkerAdmission(
    leases,
    context,
    async (admission) => {
      const { runNoxilStateWorkerOperation } = await import("./noxil-state-worker-store.js");
      admission.assertCurrent();
      return runNoxilStateWorkerOperation(
        context,
        (scope) => operation(scope, admission.identities),
        {
          assertCurrent: admission.assertCurrent,
          createAdmission: admission.createAdmission,
          signal: authority?.signal,
        },
      );
    },
    authority,
  );
}
