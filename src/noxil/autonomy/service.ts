import path from "node:path";
import { autonomyLimitsFromEnv, openAutonomyStore, type NoxilAutonomyStore } from "./store.js";

let store: NoxilAutonomyStore | null = null;

export function getNoxilAutonomyStore(): NoxilAutonomyStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "autonomy")
      : path.join(process.cwd(), ".noxil", "autonomy");
    store = openAutonomyStore(dir, autonomyLimitsFromEnv());
  }
  return store;
}

/** Test hook. */
export function resetNoxilAutonomyStore(): void {
  store = null;
}
