import path from "node:path";
import { openUsageStore, type NoxilUsageStore } from "./store.js";

let store: NoxilUsageStore | null = null;

export function getNoxilUsageStore(): NoxilUsageStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "usage")
      : path.join(process.cwd(), ".noxil", "usage");
    store = openUsageStore(dir);
  }
  return store;
}

/** Test hook. */
export function resetNoxilUsageStore(): void {
  store = null;
}
