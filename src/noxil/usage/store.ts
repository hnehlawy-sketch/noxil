import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { estimateCost, findPrice, NOXIL_DEFAULT_PRICES, type ModelPrice } from "./pricing.js";

export type UsageCounter = {
  providerId: string;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** Sum of estimates; null until at least one priced request. */
  costUsd: number | null;
  pricedRequests: number;
  unpricedRequests: number;
  firstSeenAt: string;
  updatedAt: string;
};

type UsageFile = { counters: UsageCounter[]; overrides: ModelPrice[] };

/** Per-scope usage counters + user price overrides. JSON persistence, atomic writes. */
export function openUsageStore(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const fileFor = (scope: string) => path.join(dir, `${createHash("sha256").update(scope).digest("hex").slice(0, 24)}.json`);
  const load = (scope: string): UsageFile => {
    try {
      const p = JSON.parse(fs.readFileSync(fileFor(scope), "utf8")) as UsageFile;
      return { counters: Array.isArray(p.counters) ? p.counters : [], overrides: Array.isArray(p.overrides) ? p.overrides : [] };
    } catch {
      return { counters: [], overrides: [] };
    }
  };
  const save = (scope: string, data: UsageFile) => {
    const f = fileFor(scope);
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, f);
  };
  const table = (scope: string): readonly ModelPrice[] => [...load(scope).overrides, ...NOXIL_DEFAULT_PRICES];

  return {
    /** Record one completion. local=true (costTier 0) counts as free and never estimates. */
    record(scope: string, r: { providerId: string; model: string; inputTokens?: number; outputTokens?: number; local?: boolean }): UsageCounter {
      const data = load(scope);
      const now = new Date().toISOString();
      let c = data.counters.find((x) => x.providerId === r.providerId && x.model === r.model);
      if (!c) {
        c = { providerId: r.providerId, model: r.model, requests: 0, inputTokens: 0, outputTokens: 0, costUsd: null, pricedRequests: 0, unpricedRequests: 0, firstSeenAt: now, updatedAt: now };
        data.counters.push(c);
      }
      c.requests += 1;
      c.inputTokens += r.inputTokens ?? 0;
      c.outputTokens += r.outputTokens ?? 0;
      if (r.local) {
        c.pricedRequests += 0; // free, counts as neither priced nor unpriced
      } else {
        const price = findPrice([...data.overrides, ...NOXIL_DEFAULT_PRICES], r.providerId, r.model);
        if (price && (r.inputTokens !== undefined || r.outputTokens !== undefined)) {
          c.costUsd = (c.costUsd ?? 0) + estimateCost(price, r.inputTokens ?? 0, r.outputTokens ?? 0);
          c.pricedRequests += 1;
        } else {
          c.unpricedRequests += 1;
        }
      }
      c.updatedAt = now;
      save(scope, data);
      return c;
    },
    counters(scope: string): UsageCounter[] {
      return load(scope).counters;
    },
    totals(scope: string) {
      const cs = load(scope).counters;
      return {
        requests: cs.reduce((s, c) => s + c.requests, 0),
        inputTokens: cs.reduce((s, c) => s + c.inputTokens, 0),
        outputTokens: cs.reduce((s, c) => s + c.outputTokens, 0),
        costUsd: cs.every((c) => c.costUsd === null) ? null : cs.reduce((s, c) => s + (c.costUsd ?? 0), 0),
        providers: cs.length,
      };
    },
    estimate(scope: string, q: { providerId: string; model: string; inputTokens: number; outputTokens: number; local?: boolean }) {
      if (q.local) return { costUsd: 0, priced: true, free: true };
      const price = findPrice(table(scope), q.providerId, q.model);
      if (!price) return { costUsd: null, priced: false };
      return { costUsd: estimateCost(price, q.inputTokens, q.outputTokens), priced: true, price };
    },
    setPrice(scope: string, price: ModelPrice): void {
      const data = load(scope);
      data.overrides = data.overrides.filter((p) => !(p.providerId === price.providerId && p.modelPrefix === price.modelPrefix));
      data.overrides.push(price);
      save(scope, data);
    },
    prices(scope: string) {
      return { tableDate: "2026-12-02", defaults: NOXIL_DEFAULT_PRICES, overrides: load(scope).overrides };
    },
    reset(scope: string): number {
      const data = load(scope);
      const n = data.counters.length;
      save(scope, { counters: [], overrides: data.overrides });
      return n;
    },
  };
}

export type NoxilUsageStore = ReturnType<typeof openUsageStore>;
