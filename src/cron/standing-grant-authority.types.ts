import type { NoxilStateWorkerContext } from "../state/noxil-state-worker-context.types.js";
import type { CronRunReceiptHandle } from "./store/run-receipt.types.js";

/** Existing run and Gateway checks carried to standing-grant consumption. */
export type CronStandingGrantAuthority = {
  context: NoxilStateWorkerContext;
  handle: CronRunReceiptHandle;
  assertCurrent: () => void;
};
