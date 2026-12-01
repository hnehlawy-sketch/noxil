import path from "node:path";
import { openModelInstalls } from "./store.js";

let installs: ReturnType<typeof openModelInstalls> | null = null;

export function getNoxilModelInstalls(): ReturnType<typeof openModelInstalls> {
  if (!installs) {
    const dir = process.env.NOXIL_MODELS_DIR
      ?? (process.env.NOXIL_STATE_DIR ? path.join(process.env.NOXIL_STATE_DIR, "models") : path.join(process.cwd(), ".noxil", "models"));
    installs = openModelInstalls(dir);
  }
  return installs;
}

/** Test hook. */
export function resetNoxilModelInstalls(): void {
  installs = null;
}
