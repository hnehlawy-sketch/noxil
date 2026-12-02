import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type CacheEntry = {
  key: string;
  content: string;
  providerId: string;
  model: string;
  usage?: { promptTokens?: number; completionTokens?: number };
  createdAt: string;
  lastUsedAt: string;
  hits: number;
};

export type CacheLimits = { maxEntries: number; ttlSeconds: number; maxResponseChars: number };

const DEFAULT_LIMITS: CacheLimits = { maxEntries: 1000, ttlSeconds: 86_400, maxResponseChars: 200_000 };

export function cacheLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): CacheLimits {
  const raw = env.NOXIL_CACHE_LIMITS;
  if (!raw) return DEFAULT_LIMITS;
  try {
    const p = JSON.parse(raw) as Partial<CacheLimits>;
    return {
      maxEntries: Number.isInteger(p.maxEntries) && (p.maxEntries as number) > 0 ? (p.maxEntries as number) : DEFAULT_LIMITS.maxEntries,
      ttlSeconds: Number.isInteger(p.ttlSeconds) && (p.ttlSeconds as number) > 0 ? (p.ttlSeconds as number) : DEFAULT_LIMITS.ttlSeconds,
      maxResponseChars: Number.isInteger(p.maxResponseChars) && (p.maxResponseChars as number) > 0 ? (p.maxResponseChars as number) : DEFAULT_LIMITS.maxResponseChars,
    };
  } catch {
    return DEFAULT_LIMITS;
  }
}

/** Deterministic stringify: object keys sorted recursively, so key order never changes the hash. */
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(",")}}`;
}

/** Canonical request hash: sha256 over capability + candidate provider:model list + normalized request payload. */
export function cacheKey(parts: { capability: string; candidates: string[]; request: unknown }): string {
  const h = createHash("sha256");
  h.update(parts.capability);
  h.update("\n");
  h.update(parts.candidates.join(","));
  h.update("\n");
  h.update(stableStringify(parts.request));
  return h.digest("hex");
}

type CacheFile = { entries: CacheEntry[] };

/** Per-scope (user) response cache: TTL + LRU eviction, JSON persistence, atomic writes. */
export function openCacheStore(dir: string, limits: CacheLimits = DEFAULT_LIMITS) {
  fs.mkdirSync(dir, { recursive: true });
  const fileFor = (scope: string) => path.join(dir, `${createHash("sha256").update(scope).digest("hex").slice(0, 24)}.json`);

  const load = (scope: string): CacheEntry[] => {
    try {
      const parsed = JSON.parse(fs.readFileSync(fileFor(scope), "utf8")) as CacheFile;
      return Array.isArray(parsed.entries) ? parsed.entries : [];
    } catch {
      return [];
    }
  };
  const save = (scope: string, entries: CacheEntry[]) => {
    const f = fileFor(scope);
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries }));
    fs.renameSync(tmp, f);
  };
  const alive = (entries: CacheEntry[], now = Date.now()) =>
    entries.filter((e) => now - Date.parse(e.createdAt) < limits.ttlSeconds * 1000);

  return {
    get(scope: string, key: string): CacheEntry | null {
      const entries = alive(load(scope));
      const hit = entries.find((e) => e.key === key);
      if (!hit) return null;
      hit.hits += 1;
      hit.lastUsedAt = new Date().toISOString();
      // Array order is the recency tie-break (timestamps have 1 ms resolution): most recently used goes last.
      entries.splice(entries.indexOf(hit), 1);
      entries.push(hit);
      save(scope, entries);
      return hit;
    },
    set(scope: string, entry: Omit<CacheEntry, "createdAt" | "lastUsedAt" | "hits">): void {
      if (entry.content.length > limits.maxResponseChars) return; // never cache oversized responses
      let entries = alive(load(scope)).filter((e) => e.key !== entry.key);
      const now = new Date().toISOString();
      entries.push({ ...entry, createdAt: now, lastUsedAt: now, hits: 0 });
      if (entries.length > limits.maxEntries) {
        // Newest first; entries with the same millisecond keep array order (later = more recent) as the tie-break.
        entries = entries
          .map((e, i) => ({ e, i }))
          .sort((a, b) => Date.parse(b.e.lastUsedAt) - Date.parse(a.e.lastUsedAt) || b.i - a.i)
          .slice(0, limits.maxEntries)
          .map(({ e }) => e)
          .reverse(); // back to oldest-first array order
      }
      save(scope, entries);
    },
    /** Remove one key, or everything in the scope when key is omitted. Returns removed count. */
    clear(scope: string, key?: string): number {
      const entries = load(scope);
      if (!key) {
        save(scope, []);
        return entries.length;
      }
      const kept = entries.filter((e) => e.key !== key);
      save(scope, kept);
      return entries.length - kept.length;
    },
    stats(scope: string) {
      const entries = alive(load(scope));
      return {
        entries: entries.length,
        totalHits: entries.reduce((s, e) => s + e.hits, 0),
        bytes: entries.reduce((s, e) => s + e.content.length, 0),
        ttlSeconds: limits.ttlSeconds,
        maxEntries: limits.maxEntries,
      };
    },
  };
}

export type NoxilCacheStore = ReturnType<typeof openCacheStore>;
