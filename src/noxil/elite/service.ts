import path from "node:path";
import { resolveStateDir } from "../../config/state-dir.js";
import { openEliteStore, type NoxilEliteStore } from "./elite.js";

let cached: { dir: string; store: NoxilEliteStore } | null = null;

export function getNoxilEliteStore(env: NodeJS.ProcessEnv = process.env): NoxilEliteStore {
  const dir = path.join(resolveStateDir(env), "noxil", "elite");
  if (!cached || cached.dir !== dir) cached = { dir, store: openEliteStore(dir) };
  return cached.store;
}
