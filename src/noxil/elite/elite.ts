import fs from "node:fs";
import path from "node:path";
import type { NoxilRouteCandidate } from "../router/router.js";

/** ELITE AI (free): best-model routing over the user's own provider keys. No hosted cost, no license lock.
 *  When on, the router tries providers in the user's priority order first, then the rest strongest-first
 *  (higher costTier = stronger, user-paid), and falls through to the next on any error or rate limit.
 *  When off, the router keeps its default cheapest-first order. */
export type EliteConfig = { enabled: boolean; priority: string[] };

export const MAX_ELITE_PRIORITY = 32;

export class NoxilEliteError extends Error {
  readonly code = "invalid_params";
}

export function parseEliteConfig(params: unknown): EliteConfig {
  const p = (params ?? {}) as Record<string, unknown>;
  if (typeof p.enabled !== "boolean") throw new NoxilEliteError("enabled (boolean) required");
  const raw = p.priority ?? [];
  if (!Array.isArray(raw) || raw.length > MAX_ELITE_PRIORITY || raw.some((x) => typeof x !== "string" || !x.trim() || x.length > 128)) {
    throw new NoxilEliteError(`priority must be an array of at most ${MAX_ELITE_PRIORITY} provider ids`);
  }
  const priority = raw.map((x: string) => x.trim());
  if (new Set(priority).size !== priority.length) throw new NoxilEliteError("duplicate provider in priority");
  return { enabled: p.enabled, priority };
}

/** Pure ordering used by the router. Providers in `priority` come first in that order; the rest strongest-first. */
export function eliteOrder(candidates: NoxilRouteCandidate[], cfg: EliteConfig): NoxilRouteCandidate[] {
  if (!cfg.enabled) return candidates;
  const rank = new Map(cfg.priority.map((id, i) => [id, i]));
  const listed = candidates.filter((c) => rank.has(c.providerId)).toSorted((a, b) => rank.get(a.providerId)! - rank.get(b.providerId)!);
  const rest = candidates.filter((c) => !rank.has(c.providerId)).toSorted((a, b) => b.costTier - a.costTier || a.providerId.localeCompare(b.providerId));
  return [...listed, ...rest];
}

export function openEliteStore(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "elite.json");
  return {
    get(): EliteConfig {
      try {
        const j = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<EliteConfig>;
        return { enabled: j.enabled === true, priority: Array.isArray(j.priority) ? j.priority.filter((x): x is string => typeof x === "string") : [] };
      } catch { return { enabled: false, priority: [] }; }
    },
    set(cfg: EliteConfig): EliteConfig {
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(cfg));
      fs.renameSync(`${file}.tmp`, file);
      return cfg;
    },
  };
}
export type NoxilEliteStore = ReturnType<typeof openEliteStore>;
