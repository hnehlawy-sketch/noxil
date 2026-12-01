import { createHash } from "node:crypto";

/**
 * Embedding providers for RAG.
 * - local "hash" embedder: deterministic token-hashing vector (dims fixed), zero cost, offline, no key.
 *   Good enough for keyword-ish similarity; provider embeddings are better when the user adds a key.
 * - provider embeddings via the router's providers (capability "embed") are wired in the service layer.
 */

export const HASH_EMBED_DIMS = 512;

function tokenize(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9_\u00c0-\u024f\u0370-\u03ff\u0600-\u06ff]+/u).filter((t) => t.length > 1);
}

/** Deterministic feature-hashing embedding: token hashes into fixed dims, L2-normalized. */
export function hashEmbed(text: string, dims: number = HASH_EMBED_DIMS): number[] {
  const v = new Array<number>(dims).fill(0);
  for (const tok of tokenize(text)) {
    const h = createHash("sha256").update(tok, "utf8").digest();
    const idx = h.readUInt32LE(0) % dims;
    const sign = h[4]! % 2 === 0 ? 1 : -1;
    v[idx]! += sign;
    // bigram-ish: include a salted second position for a little more spread
    const idx2 = h.readUInt32LE(5) % dims;
    v[idx2]! += sign * 0.5;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export function cosine(a: readonly number[], b: readonly number[]): number {
  let s = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) s += a[i]! * b[i]!;
  return s;
}

/** Mean-pool a set of provider vectors (they arrive already per-chunk from the API). */
export function normalize(vec: readonly number[]): number[] {
  const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
  return vec.map((x) => x / norm);
}
