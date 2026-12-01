import type { NoxilStateDatabaseOptions } from "../state/noxil-state-db-contract.js";
import type { NoxilStateWorkerLeaseContext } from "../state/noxil-state-lease-context.js";
import type { NoxilStateWorkerContext } from "../state/noxil-state-worker-context.types.js";

export type TemplateMutationStateOptions = NoxilStateDatabaseOptions & {
  stateMode?: "worker";
  assertCurrent?: () => void;
  prepareEffect?: () => Promise<void>;
  leaseSet?: {
    context: NoxilStateWorkerContext;
    leases: readonly NoxilStateWorkerLeaseContext[];
  };
};
