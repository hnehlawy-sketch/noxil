import type { captureRuntimeWorkerSource } from "../infra/runtime-worker-generation.js";
import type { SqliteWorkerAdmissionCleanup } from "../infra/sqlite-worker-broker.types.js";
import type {
  getSqliteWorkerActorIdentity,
  SqliteWorkerStore,
} from "../infra/sqlite-worker-store.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";
import type { NoxilStateWorkerOperations } from "./noxil-state-worker-contract.js";

export type Store = SqliteWorkerStore<NoxilStateWorkerOperations>;
export type DomainScope = Pick<SqliteWorkerStore<NoxilStateWorkerOperations>, "execute">;
export type IdleTimer = ReturnType<typeof setTimeout> & { unref?: () => void };
export type Entry = {
  source: ReturnType<typeof captureRuntimeWorkerSource>;
  context: NoxilStateWorkerContext;
  opening: Promise<Store | undefined>;
  existingOnly: boolean;
  store?: Store;
  actor?: ReturnType<typeof getSqliteWorkerActorIdentity>;
  bound?: boolean;
  cleanup?: SqliteWorkerAdmissionCleanup;
  nativeLostListeners: Set<() => void>;
  activeOperations: number;
  idleTimer?: IdleTimer;
  idleSince?: number;
};
