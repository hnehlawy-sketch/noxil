import path from "node:path";
import { openChannelsStore, type NoxilChannelsStore } from "./store.js";

let store: NoxilChannelsStore | null = null;

export function getNoxilChannelsStore(): NoxilChannelsStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "channels")
      : path.join(process.cwd(), ".noxil", "channels");
    store = openChannelsStore(dir);
  }
  return store;
}

/** Test hook. */
export function resetNoxilChannelsStore(): void {
  store = null;
}
