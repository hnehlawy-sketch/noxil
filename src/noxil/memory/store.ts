import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Noxil persistent memory: explicit, per-user-scoped long-term memory.
 * Complements the upstream memory-core plugin (agent auto-memory with dreaming):
 * this module is the deterministic store the user and the UI own directly.
 *
 * Primary backend: node:sqlite with FTS5 (when the runtime provides it).
 * Fallback backend: JSON file store with naive ranking, so memory works everywhere.
 */

export const NOXIL_MEMORY_KINDS = ["fact", "preference", "decision", "event"] as const;
export type NoxilMemoryKind = (typeof NOXIL_MEMORY_KINDS)[number];

export type NoxilMemoryRecord = {
  id: string;
  scope: string;
  kind: NoxilMemoryKind;
  text: string;
  source: string;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  ttlSeconds?: number;
  accessCount: number;
  lastAccessedAt?: number;
};

export type NoxilMemoryDraft = {
  scope: string;
  kind: NoxilMemoryKind;
  text: string;
  source?: string;
  confidence?: number;
  ttlSeconds?: number;
};

export type NoxilMemoryPatch = Partial<Pick<NoxilMemoryRecord, "text" | "kind" | "confidence" | "ttlSeconds">>;

export type NoxilMemorySearchHit = { record: NoxilMemoryRecord; score: number };

export type NoxilMemoryListOpts = { kinds?: readonly NoxilMemoryKind[]; since?: number; limit?: number; offset?: number };
export type NoxilMemorySearchOpts = { kinds?: readonly NoxilMemoryKind[]; since?: number; limit?: number };

export interface NoxilMemoryStore {
  readonly backend: "sqlite" | "file";
  /** Insert, or update the existing record when the same scope already holds the same normalized text. */
  put(draft: NoxilMemoryDraft): { record: NoxilMemoryRecord; created: boolean };
  get(scope: string, id: string): NoxilMemoryRecord | null;
  update(scope: string, id: string, patch: NoxilMemoryPatch): NoxilMemoryRecord | null;
  remove(scope: string, id: string): boolean;
  list(scope: string, opts?: NoxilMemoryListOpts): { items: NoxilMemoryRecord[]; total: number };
  search(scope: string, query: string, opts?: NoxilMemorySearchOpts): NoxilMemorySearchHit[];
  counts(scope: string): { total: number; byKind: Record<NoxilMemoryKind, number> };
  exportAll(scope: string): NoxilMemoryRecord[];
  importAll(scope: string, records: readonly NoxilMemoryRecord[]): { imported: number; updated: number };
  touch(scope: string, ids: readonly string[], at?: number): void;
  close(): void;
}

export function normalizeMemoryText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

function textHash(scope: string, text: string): string {
  return createHash("sha256").update(`${scope}\n${normalizeMemoryText(text)}`, "utf8").digest("hex");
}

function newId(): string {
  return `mem_${randomBytes(9).toString("base64url")}`;
}

function isExpired(r: NoxilMemoryRecord, now: number): boolean {
  return r.ttlSeconds !== undefined && r.createdAt + r.ttlSeconds * 1000 <= now;
}

function applyListOpts(rows: NoxilMemoryRecord[], opts: NoxilMemoryListOpts | undefined, now: number): { items: NoxilMemoryRecord[]; total: number } {
  let out = rows.filter((r) => !isExpired(r, now));
  if (opts?.kinds?.length) out = out.filter((r) => opts.kinds!.includes(r.kind));
  if (opts?.since !== undefined) out = out.filter((r) => r.updatedAt >= opts.since!);
  out = out.toSorted((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
  const total = out.length;
  const offset = opts?.offset ?? 0;
  const limit = opts?.limit ?? 50;
  return { items: out.slice(offset, offset + limit), total };
}

function keepSearchOpts(hits: NoxilMemorySearchHit[], opts: NoxilMemorySearchOpts | undefined, now: number): NoxilMemorySearchHit[] {
  let out = hits.filter((h) => !isExpired(h.record, now));
  if (opts?.kinds?.length) out = out.filter((h) => opts.kinds!.includes(h.record.kind));
  if (opts?.since !== undefined) out = out.filter((h) => h.record.updatedAt >= opts.since!);
  return out.slice(0, opts?.limit ?? 10);
}

function terms(query: string): string[] {
  return query.toLowerCase().split(/\s+/).map((t) => t.trim()).filter((t) => t.length > 0).slice(0, 16);
}

/* ---------- SQLite backend (node:sqlite + FTS5) ---------- */

type SqliteStatement = { run(...p: unknown[]): { changes: number | bigint }; get(...p: unknown[]): unknown; all(...p: unknown[]): unknown[] };
type SqliteDb = { exec(sql: string): void; prepare(sql: string): SqliteStatement; close(): void };

type MemoryRow = {
  rowid: number; id: string; scope: string; kind: string; text: string; source: string;
  confidence: number; created_at: number; updated_at: number; ttl_seconds: number | null;
  access_count: number; last_accessed_at: number | null; rank?: number;
};

function rowToRecord(r: MemoryRow): NoxilMemoryRecord {
  return {
    id: r.id, scope: r.scope, kind: r.kind as NoxilMemoryKind, text: r.text, source: r.source,
    confidence: r.confidence, createdAt: r.created_at, updatedAt: r.updated_at,
    ...(r.ttl_seconds !== null ? { ttlSeconds: r.ttl_seconds } : {}),
    accessCount: r.access_count,
    ...(r.last_accessed_at !== null ? { lastAccessedAt: r.last_accessed_at } : {}),
  };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS memories(
  id TEXT NOT NULL,
  scope TEXT NOT NULL,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  confidence REAL NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  ttl_seconds INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0,
  last_accessed_at INTEGER,
  UNIQUE(scope, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS memories_hash ON memories(scope, text_hash);
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(text, content='memories', content_rowid='rowid');
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, text) VALUES (new.rowid, new.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES('delete', old.rowid, old.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, text) VALUES('delete', old.rowid, old.text);
  INSERT INTO memories_fts(rowid, text) VALUES (new.rowid, new.text);
END;
`;

function ftsQuery(query: string): string | null {
  const ts = terms(query);
  if (ts.length === 0) return null;
  // OR semantics: any term matches; bm25 ranks fuller matches higher.
  return ts.map((t) => `"${t.replace(/"/g, '""')}"*`).join(" OR ");
}

export function createSqliteStore(db: SqliteDb): NoxilMemoryStore {
  db.exec(SCHEMA);
  const now = () => Date.now();

  function insertDraft(draft: NoxilMemoryDraft): NoxilMemoryRecord {
    const ts = now();
    const rec: NoxilMemoryRecord = {
      id: newId(), scope: draft.scope, kind: draft.kind, text: draft.text,
      source: draft.source ?? "", confidence: draft.confidence ?? 1,
      createdAt: ts, updatedAt: ts,
      ...(draft.ttlSeconds !== undefined ? { ttlSeconds: draft.ttlSeconds } : {}),
      accessCount: 0,
    };
    db.prepare(
      `INSERT INTO memories(id, scope, kind, text, text_hash, source, confidence, created_at, updated_at, ttl_seconds, access_count)
       VALUES (?,?,?,?,?,?,?,?,?,?,0)`,
    ).run(rec.id, rec.scope, rec.kind, rec.text, textHash(rec.scope, rec.text), rec.source, rec.confidence, rec.createdAt, rec.updatedAt, rec.ttlSeconds ?? null);
    return rec;
  }

  return {
    backend: "sqlite",
    put(draft) {
      const existing = db.prepare(`SELECT * FROM memories WHERE scope=? AND text_hash=?`).get(draft.scope, textHash(draft.scope, draft.text)) as MemoryRow | undefined;
      if (existing) {
        const merged: NoxilMemoryPatch = {
          confidence: Math.max(existing.confidence, draft.confidence ?? 1),
          ...(draft.ttlSeconds !== undefined ? { ttlSeconds: draft.ttlSeconds } : {}),
        };
        const rec = this.update(draft.scope, existing.id, merged);
        return { record: rec ?? rowToRecord(existing), created: false };
      }
      return { record: insertDraft(draft), created: true };
    },
    get(scope, id) {
      const r = db.prepare(`SELECT * FROM memories WHERE scope=? AND id=?`).get(scope, id) as MemoryRow | undefined;
      if (!r) return null;
      const rec = rowToRecord(r);
      return isExpired(rec, now()) ? null : rec;
    },
    update(scope, id, patch) {
      const cur = db.prepare(`SELECT * FROM memories WHERE scope=? AND id=?`).get(scope, id) as MemoryRow | undefined;
      if (!cur) return null;
      const next = {
        text: patch.text ?? cur.text,
        kind: patch.kind ?? (cur.kind as NoxilMemoryKind),
        confidence: patch.confidence ?? cur.confidence,
        ttl_seconds: patch.ttlSeconds !== undefined ? patch.ttlSeconds : cur.ttl_seconds,
      };
      db.prepare(
        `UPDATE memories SET text=?, kind=?, confidence=?, ttl_seconds=?, text_hash=?, updated_at=? WHERE scope=? AND id=?`,
      ).run(next.text, next.kind, next.confidence, next.ttl_seconds, textHash(scope, next.text), now(), scope, id);
      return this.get(scope, id);
    },
    remove(scope, id) {
      const r = db.prepare(`DELETE FROM memories WHERE scope=? AND id=?`).run(scope, id);
      return Number(r.changes) > 0;
    },
    list(scope, opts) {
      const rows = (db.prepare(`SELECT * FROM memories WHERE scope=?`).all(scope) as MemoryRow[]).map(rowToRecord);
      return applyListOpts(rows, opts, now());
    },
    search(scope, query, opts) {
      const q = ftsQuery(query);
      if (!q) return [];
      const rows = db.prepare(
        `SELECT m.*, bm25(memories_fts) AS rank FROM memories_fts JOIN memories m ON m.rowid = memories_fts.rowid
         WHERE memories_fts MATCH ? AND m.scope=? ORDER BY rank LIMIT 64`,
      ).all(q, scope) as MemoryRow[];
      const hits = rows.map((r) => ({ record: rowToRecord(r), score: -(r.rank ?? 0) }));
      return keepSearchOpts(hits, opts, now());
    },
    counts(scope) {
      const rows = db.prepare(`SELECT kind, COUNT(*) AS c FROM memories WHERE scope=? GROUP BY kind`).all(scope) as { kind: string; c: number | bigint }[];
      const byKind = Object.fromEntries(NOXIL_MEMORY_KINDS.map((k) => [k, 0])) as Record<NoxilMemoryKind, number>;
      let total = 0;
      const ts = now();
      for (const r of rows) {
        // expired rows are excluded one by one (cheap at this scale)
        byKind[r.kind as NoxilMemoryKind] = Number(r.c);
        total += Number(r.c);
      }
      const expired = (db.prepare(`SELECT id, created_at, ttl_seconds FROM memories WHERE scope=? AND ttl_seconds IS NOT NULL`).all(scope) as { id: string; created_at: number; ttl_seconds: number }[])
        .filter((r) => r.created_at + r.ttl_seconds * 1000 <= ts).length;
      return { total: total - expired, byKind };
    },
    exportAll(scope) {
      const rows = (db.prepare(`SELECT * FROM memories WHERE scope=? ORDER BY created_at`).all(scope) as MemoryRow[]).map(rowToRecord);
      return rows.filter((r) => !isExpired(r, now()));
    },
    importAll(scope, records) {
      let imported = 0;
      let updated = 0;
      for (const r of records) {
        const res = this.put({ scope, kind: r.kind, text: r.text, source: r.source, confidence: r.confidence, ...(r.ttlSeconds !== undefined ? { ttlSeconds: r.ttlSeconds } : {}) });
        if (res.created) imported += 1; else updated += 1;
      }
      return { imported, updated };
    },
    touch(scope, ids, at) {
      const ts = at ?? now();
      const stmt = db.prepare(`UPDATE memories SET access_count = access_count + 1, last_accessed_at=? WHERE scope=? AND id=?`);
      for (const id of ids) stmt.run(ts, scope, id);
    },
    close() { db.close(); },
  };
}

/* ---------- JSON file fallback backend ---------- */

function naiveScore(text: string, ts: readonly string[]): number {
  const hay = text.toLowerCase();
  let matched = 0;
  let s = 0;
  for (const t of ts) {
    if (!hay.includes(t)) continue;
    matched += 1;
    s += 1 + (hay.split(t).length - 1) * 0.25;
  }
  if (matched === 0) return 0;
  // OR semantics with a coverage factor: full term coverage scores highest.
  return s * (0.5 + matched / (2 * ts.length));
}

export function createFileStore(file: string): NoxilMemoryStore {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let rows: NoxilMemoryRecord[] = [];
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as NoxilMemoryRecord[];
      if (Array.isArray(parsed)) rows = parsed;
    } catch { rows = []; }
  }
  const now = () => Date.now();
  function persist(): void {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rows));
    fs.renameSync(tmp, file);
  }
  const store: NoxilMemoryStore = {
    backend: "file",
    put(draft) {
      const h = textHash(draft.scope, draft.text);
      const existing = rows.find((r) => r.scope === draft.scope && textHash(r.scope, r.text) === h);
      if (existing) {
        existing.confidence = Math.max(existing.confidence, draft.confidence ?? 1);
        if (draft.ttlSeconds !== undefined) existing.ttlSeconds = draft.ttlSeconds;
        existing.updatedAt = now();
        persist();
        return { record: { ...existing }, created: false };
      }
      const ts = now();
      const rec: NoxilMemoryRecord = {
        id: newId(), scope: draft.scope, kind: draft.kind, text: draft.text,
        source: draft.source ?? "", confidence: draft.confidence ?? 1,
        createdAt: ts, updatedAt: ts,
        ...(draft.ttlSeconds !== undefined ? { ttlSeconds: draft.ttlSeconds } : {}),
        accessCount: 0,
      };
      rows.push(rec);
      persist();
      return { record: { ...rec }, created: true };
    },
    get(scope, id) {
      const r = rows.find((x) => x.scope === scope && x.id === id);
      if (!r || isExpired(r, now())) return null;
      return { ...r };
    },
    update(scope, id, patch) {
      const r = rows.find((x) => x.scope === scope && x.id === id);
      if (!r) return null;
      if (patch.text !== undefined) r.text = patch.text;
      if (patch.kind !== undefined) r.kind = patch.kind;
      if (patch.confidence !== undefined) r.confidence = patch.confidence;
      if (patch.ttlSeconds !== undefined) r.ttlSeconds = patch.ttlSeconds;
      r.updatedAt = now();
      persist();
      return { ...r };
    },
    remove(scope, id) {
      const n = rows.length;
      rows = rows.filter((x) => !(x.scope === scope && x.id === id));
      if (rows.length !== n) persist();
      return rows.length !== n;
    },
    list(scope, opts) {
      return applyListOpts(rows.filter((r) => r.scope === scope).map((r) => ({ ...r })), opts, now());
    },
    search(scope, query, opts) {
      const ts = terms(query);
      if (ts.length === 0) return [];
      const hits = rows.filter((r) => r.scope === scope)
        .map((r) => ({ record: { ...r }, score: naiveScore(r.text, ts) }))
        .filter((h) => h.score > 0)
        .toSorted((a, b) => b.score - a.score);
      return keepSearchOpts(hits, opts, now());
    },
    counts(scope) {
      const ts = now();
      const byKind = Object.fromEntries(NOXIL_MEMORY_KINDS.map((k) => [k, 0])) as Record<NoxilMemoryKind, number>;
      let total = 0;
      for (const r of rows) {
        if (r.scope !== scope || isExpired(r, ts)) continue;
        byKind[r.kind] += 1;
        total += 1;
      }
      return { total, byKind };
    },
    exportAll(scope) {
      const ts = now();
      return rows.filter((r) => r.scope === scope && !isExpired(r, ts)).map((r) => ({ ...r }));
    },
    importAll(scope, records) {
      let imported = 0;
      let updated = 0;
      for (const r of records) {
        const res = store.put({ scope, kind: r.kind, text: r.text, source: r.source, confidence: r.confidence, ...(r.ttlSeconds !== undefined ? { ttlSeconds: r.ttlSeconds } : {}) });
        if (res.created) imported += 1; else updated += 1;
      }
      return { imported, updated };
    },
    touch(scope, ids, at) {
      const ts = at ?? now();
      for (const r of rows) {
        if (r.scope === scope && ids.includes(r.id)) {
          r.accessCount += 1;
          r.lastAccessedAt = ts;
        }
      }
      persist();
    },
    close() { persist(); },
  };
  return store;
}

/* ---------- Factory ---------- */

function loadDatabaseSync(): (new (file: string) => SqliteDb) | null {
  try {
    const mod = (process as unknown as { getBuiltinModule?: (id: string) => { DatabaseSync?: unknown } }).getBuiltinModule?.("node:sqlite");
    return typeof mod?.DatabaseSync === "function" ? (mod.DatabaseSync as new (file: string) => SqliteDb) : null;
  } catch {
    return null;
  }
}

/** Open the memory store rooted at `dir` (created when missing). SQLite + FTS5 when available, JSON file otherwise. */
export function openNoxilMemoryStore(dir: string): NoxilMemoryStore {
  fs.mkdirSync(dir, { recursive: true });
  const DatabaseSync = loadDatabaseSync();
  if (DatabaseSync) {
    let db: SqliteDb | null = null;
    try {
      db = new DatabaseSync(path.join(dir, "memory.db"));
      const store = createSqliteStore(db);
      store.search("__probe__", "probe"); // proves schema + FTS5 work on this runtime
      return store;
    } catch {
      try { db?.close(); } catch { /* already closed */ }
    }
  }
  return createFileStore(path.join(dir, "memory.json"));
}
