import type { NoxilMemoryKind, NoxilMemoryRecord, NoxilMemorySearchHit, NoxilMemoryStore } from "./store.js";

/** Ranked recall over the memory store: store ranking, then recency and frequency boost. */

export type NoxilRecallOpts = {
  scope: string;
  query: string;
  limit?: number;
  since?: number;
  kinds?: readonly NoxilMemoryKind[];
  /** When set, also pack the top hits into a single context string capped at this many chars. */
  maxChars?: number;
};

export type NoxilRecallItem = {
  id: string;
  kind: NoxilMemoryKind;
  text: string;
  score: number;
  createdAt: number;
  updatedAt: number;
};

export type NoxilRecallResult = { items: NoxilRecallItem[]; context?: string };

const DAY_MS = 86_400_000;

function recencyBoost(updatedAt: number, now: number): number {
  const ageDays = Math.max(0, (now - updatedAt) / DAY_MS);
  return 1 + 1 / (1 + ageDays / 30); // 2x today, ~1x after a long time
}

function frequencyBoost(accessCount: number): number {
  return 1 + Math.min(0.5, Math.log1p(accessCount) * 0.1);
}

export function recallMemories(store: NoxilMemoryStore, opts: NoxilRecallOpts, now: number = Date.now()): NoxilRecallResult {
  const limit = Math.min(Math.max(1, opts.limit ?? 10), 20);
  const hits = store.search(opts.scope, opts.query, { ...(opts.kinds ? { kinds: opts.kinds } : {}), ...(opts.since !== undefined ? { since: opts.since } : {}), limit: 64 });
  const reranked: NoxilMemorySearchHit[] = hits
    .map((h) => ({ record: h.record, score: h.score * recencyBoost(h.record.updatedAt, now) * frequencyBoost(h.record.accessCount) * (0.5 + h.record.confidence / 2) }))
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit);
  store.touch(opts.scope, reranked.map((h) => h.record.id), now);
  const items: NoxilRecallItem[] = reranked.map((h) => ({
    id: h.record.id, kind: h.record.kind, text: h.record.text, score: Math.round(h.score * 1000) / 1000,
    createdAt: h.record.createdAt, updatedAt: h.record.updatedAt,
  }));
  const result: NoxilRecallResult = { items };
  if (opts.maxChars !== undefined) {
    result.context = packMemoryContext(reranked.map((h) => h.record), opts.maxChars);
  }
  return result;
}

/** Bullet lines "- [kind] text" capped at maxChars; whole lines only, never a cut-off line. */
export function packMemoryContext(records: readonly NoxilMemoryRecord[], maxChars: number): string {
  const lines: string[] = [];
  let used = 0;
  for (const r of records) {
    const line = `- [${r.kind}] ${r.text.trim().replace(/\s+/g, " ")}`;
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join("\n");
}
