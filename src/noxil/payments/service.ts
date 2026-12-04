import path from "node:path";
import { openPaymentApprovals, type NoxilPaymentApprovals } from "./approvals.js";

let store: NoxilPaymentApprovals | null = null;

export function getNoxilPaymentApprovals(): NoxilPaymentApprovals {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "payments")
      : path.join(process.cwd(), ".noxil", "payments");
    store = openPaymentApprovals(dir);
  }
  return store;
}

/** Test hook. */
export function resetNoxilPaymentApprovals(): void {
  store = null;
}
