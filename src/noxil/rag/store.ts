import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { chunkText } from "./chunk.js";
import { cosine, hashEmbed } from "./embed.js";

/**
 * RAG index: user files/text, chunked and embedded, persisted as JSON.
 * Per-user scoped like memory. Free path: local hashing embeddings (no key, offline).
 * Provider embeddings (capability "embed" via the router) can be layered on later;
 * the store is embedding-agnostic (it just keeps vectors + a marker of which embedder made them).
 */

export type NoxilRagChunkRecord = {
  id: string;
  sourceId: string;
  index: number;
  text: string;
  start: number;
  end: number;
  vector: number[];
  embedder: string; // "hash" or provider:model
};

export type NoxilRagSource = {
  id: string;
  scope: string;
  title: string;
  origin: "file" | "text";
  path?: string;
  bytes: number;
  chunkCount: number;
  embedder: string;
  contentHash: string;
  createdAt: number;
  updatedAt: number;
};

export class NoxilRagError extends Error {
  readonly code: "invalid_params" | "not_found" | "too_large";
  constructor(code: NoxilRagError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

export const NOXIL_RAG_LIMITS = { sourceBytesMax: 2_000_000, sourcesMax: 500, queryMax: 1000, chunksMaxTotal: 50_000 } as const;

export type NoxilRagHit = { chunk: NoxilRagChunkRecord; source: NoxilRagSource; score: number };

type StoreFile = { sources: NoxilRagSource[]; chunks: NoxilRagChunkRecord[] };

export type NoxilRagEmbedFn = (texts: string[]) => Promise<{ vectors: number[][]; embedder: string }>;

export function openRagStore(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "rag-index.json");
  let data: StoreFile = { sources: [], chunks: [] };
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as StoreFile;
      if (Array.isArray(parsed.sources) && Array.isArray(parsed.chunks)) data = parsed;
    } catch { data = { sources: [], chunks: [] }; }
  }
  function persist(): void {
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  }
  let seq = data.chunks.length + data.sources.length;

  return {
    sources(scope: string): NoxilRagSource[] {
      return data.sources.filter((s) => s.scope === scope).map((s) => ({ ...s }));
    },
    async addSource(
      scope: string,
      input: { title: string; text: string; origin: "file" | "text"; path?: string },
      embed: NoxilRagEmbedFn,
    ): Promise<NoxilRagSource> {
      const title = input.title.trim();
      if (!title || title.length > 300) throw new NoxilRagError("invalid_params", "title required (max 300 chars)");
      if (!input.text.trim()) throw new NoxilRagError("invalid_params", "text is empty");
      const bytes = Buffer.byteLength(input.text, "utf8");
      if (bytes > NOXIL_RAG_LIMITS.sourceBytesMax) throw new NoxilRagError("too_large", `source exceeds ${NOXIL_RAG_LIMITS.sourceBytesMax} bytes`);
      if (data.sources.filter((s) => s.scope === scope).length >= NOXIL_RAG_LIMITS.sourcesMax) throw new NoxilRagError("too_large", "source limit reached");
      const contentHash = createHash("sha256").update(input.text, "utf8").digest("hex").slice(0, 16);
      const existing = data.sources.find((s) => s.scope === scope && s.title === title);
      const chunks = chunkText(input.text);
      if (data.chunks.length + chunks.length > NOXIL_RAG_LIMITS.chunksMaxTotal) throw new NoxilRagError("too_large", "index chunk limit reached");
      const { vectors, embedder } = await embed(chunks.map((c) => c.text));
      if (vectors.length !== chunks.length) throw new NoxilRagError("invalid_params", "embedder returned wrong vector count");
      const now = Date.now();
      let source: NoxilRagSource;
      if (existing) {
        data.chunks = data.chunks.filter((c) => c.sourceId !== existing.id);
        source = { ...existing, bytes, chunkCount: chunks.length, embedder, contentHash, updatedAt: now };
        data.sources = data.sources.map((s) => (s.id === existing.id ? source : s));
      } else {
        source = {
          id: `rags_${(++seq).toString(36)}_${Date.now().toString(36)}`,
          scope, title, origin: input.origin, ...(input.path ? { path: input.path } : {}),
          bytes, chunkCount: chunks.length, embedder, contentHash, createdAt: now, updatedAt: now,
        };
        data.sources.push(source);
      }
      chunks.forEach((c, i) => {
        data.chunks.push({
          id: `ragc_${(++seq).toString(36)}_${i.toString(36)}`,
          sourceId: source.id, index: c.index, text: c.text, start: c.start, end: c.end,
          vector: vectors[i]!, embedder,
        });
      });
      persist();
      return { ...source };
    },
    removeSource(scope: string, sourceId: string): boolean {
      const src = data.sources.find((s) => s.scope === scope && s.id === sourceId);
      if (!src) return false;
      data.sources = data.sources.filter((s) => s.id !== sourceId);
      data.chunks = data.chunks.filter((c) => c.sourceId !== sourceId);
      persist();
      return true;
    },
    async query(scope: string, queryText: string, opts?: { limit?: number; sourceId?: string; embedder?: string }, embedQuery?: (text: string) => Promise<number[]>): Promise<NoxilRagHit[]> {
      const q = queryText.trim();
      if (!q || q.length > NOXIL_RAG_LIMITS.queryMax) throw new NoxilRagError("invalid_params", "query required (max 1000 chars)");
      const limit = Math.min(Math.max(1, opts?.limit ?? 8), 30);
      const scoped = data.chunks.filter((c) => {
        const src = data.sources.find((s) => s.id === c.sourceId);
        // only chunks embedded by the active embedder: mixing vector spaces yields garbage scores
        return src?.scope === scope && (!opts?.sourceId || c.sourceId === opts.sourceId) && (!opts?.embedder || c.embedder === opts.embedder);
      });
      if (scoped.length === 0) return [];
      const qv = embedQuery ? await embedQuery(q) : hashEmbed(q);
      const hits = scoped
        .map((c) => ({ chunk: c, source: data.sources.find((s) => s.id === c.sourceId)!, score: cosine(qv, c.vector) }))
        .toSorted((a, b) => b.score - a.score)
        .slice(0, limit);
      return hits.map((h) => ({ chunk: { ...h.chunk, vector: [] }, source: { ...h.source }, score: Math.round(h.score * 1000) / 1000 }));
    },
    stats(scope: string): { sources: number; chunks: number; bytes: number; embedders: string[] } {
      const srcs = data.sources.filter((s) => s.scope === scope);
      const ids = new Set(srcs.map((s) => s.id));
      const chunks = data.chunks.filter((c) => ids.has(c.sourceId));
      return {
        sources: srcs.length,
        chunks: chunks.length,
        bytes: srcs.reduce((s, x) => s + x.bytes, 0),
        embedders: [...new Set(srcs.map((s) => s.embedder))],
      };
    },
  };
}

export type NoxilRagStore = ReturnType<typeof openRagStore>;

/** Default free embedder: local hashing vectors. */
export const hashEmbedFn: NoxilRagEmbedFn = async (texts) => ({ vectors: texts.map((t) => hashEmbed(t)), embedder: "hash" });
