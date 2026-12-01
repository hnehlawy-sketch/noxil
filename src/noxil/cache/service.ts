import path from "node:path";
import { cacheLimitsFromEnv, openCacheStore, type NoxilCacheStore } from "./store.js";

let store: NoxilCacheStore | null = null;

export function getNoxilCacheStore(): NoxilCacheStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "cache")
      : path.join(process.cwd(), ".noxil", "cache");
    store = openCacheStore(dir, cacheLimitsFromEnv());
  }
  return store;
}

/** Test hook. */
export function resetNoxilCacheStore(): void {
  store = null;
}
