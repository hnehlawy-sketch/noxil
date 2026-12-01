import type { SqliteWorkerAdmissionRequest } from "../infra/sqlite-worker-operation-admission.js";
import type { AgentDeletionCleanupWorkerAuthority } from "./agent-deletion-cleanup.types.js";
import type { AgentDeletionWorkerGuard } from "./agent-deletion-worker-contract.js";
import type { NoxilStateAsyncLeaseContext } from "./noxil-state-lease-context.js";
import type { withNoxilStateLeaseAsync } from "./noxil-state-lease.js";
import type { DomainScope } from "./noxil-state-worker-store.types.js";

export type AgentDeletionWorkerAuthority = AgentDeletionCleanupWorkerAuthority & {
  withStateLease<T>(
    options: Parameters<typeof withNoxilStateLeaseAsync>[0],
    run: (
      lease: NoxilStateAsyncLeaseContext,
      assertCurrentHost: () => void,
      assertCurrentFinal: () => void,
    ) => Promise<T>,
  ): Promise<T>;
  runWithWorker<T>(
    operation: (scope: DomainScope, guard: AgentDeletionWorkerGuard) => Promise<T>,
    options?: {
      assertCurrent?: () => void;
      onCommitted?: (facts: unknown) => void;
      onAdmission?: (request: SqliteWorkerAdmissionRequest, stateIdentityKey: string) => void;
    },
  ): Promise<T>;
};
