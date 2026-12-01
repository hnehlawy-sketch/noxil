import path from "node:path";
import { openPairingStore, type NoxilPairingStore } from "./store.js";

let store: NoxilPairingStore | null = null;

export function getNoxilPairingStore(): NoxilPairingStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "pairing")
      : path.join(process.cwd(), ".noxil", "pairing");
    store = openPairingStore(dir);
  }
  return store;
}

/** Test hook. */
export function resetNoxilPairingStore(): void {
  store = null;
}
