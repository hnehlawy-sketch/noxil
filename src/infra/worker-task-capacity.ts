import { createWorkerComputeCapacity } from "@noxil/worker-runtime";
import { resolveGlobalSingleton } from "../shared/global-singleton.js";
import { resolveWorkerComputeLimit } from "./worker-pool-sizing.js";

export {
  DEFAULT_WORKER_PENDING_TASKS,
  DEFAULT_WORKER_PENDING_BYTES,
} from "@noxil/worker-runtime";

/** All runtime chunks share the same host-owned computation budget. */
export function getWorkerComputeCapacity() {
  return resolveGlobalSingleton(Symbol.for("noxil.workerComputeCapacity"), () =>
    createWorkerComputeCapacity(resolveWorkerComputeLimit()),
  );
}
