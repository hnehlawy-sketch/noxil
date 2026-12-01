import path from "node:path";
import { resolveStateDir } from "../../config/state-dir.js";
import { openProviderRegistry, type NoxilProviderRegistry } from "./registry.js";

/** Process-wide provider registry singleton, rooted at <stateDir>/noxil. */

let cached: { dir: string; registry: NoxilProviderRegistry } | null = null;

export function providerRegistryDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(resolveStateDir(env), "noxil");
}

export function getNoxilProviderRegistry(env: NodeJS.ProcessEnv = process.env): NoxilProviderRegistry {
  const dir = providerRegistryDir(env);
  if (!cached || cached.dir !== dir) {
    cached = { dir, registry: openProviderRegistry(dir) };
  }
  return cached.registry;
}
