import path from "node:path";
import { resolveStateDir } from "../../config/state-dir.js";
import { openNoxilMemoryStore, type NoxilMemoryStore } from "./store.js";

/** Process-wide memory store singleton, rooted at <stateDir>/noxil/memory. */

let cached: { dir: string; store: NoxilMemoryStore } | null = null;

export function memoryDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveStateDir(env), "noxil", "memory");
}

export function getNoxilMemoryStore(env: NodeJS.ProcessEnv = process.env): NoxilMemoryStore {
  const dir = memoryDir(env);
  if (!cached || cached.dir !== dir) {
    cached = { dir, store: openNoxilMemoryStore(dir) };
  }
  return cached.store;
}

/** Per-user scope key: the authenticated gateway user, or "local" on a single-user local gateway. */
export function memoryScopeForClient(client: { authenticatedUserId?: string | null } | null | undefined): string {
  const id = client?.authenticatedUserId?.trim();
  return id && id.length > 0 && id.length <= 200 ? id : "local";
}
