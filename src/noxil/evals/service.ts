import path from "node:path";
import { evalLimitsFromEnv, openEvalStore, type NoxilEvalStore } from "./store.js";

let store: NoxilEvalStore | null = null;

export function getNoxilEvalStore(): NoxilEvalStore {
  if (!store) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "evals")
      : path.join(process.cwd(), ".noxil", "evals");
    store = openEvalStore(dir, evalLimitsFromEnv());
  }
  return store;
}

/** Test hook. */
export function resetNoxilEvalStore(): void {
  store = null;
}
