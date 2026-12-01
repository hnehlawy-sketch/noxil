import path from "node:path";
import { resolveStateDir } from "../../config/state-dir.js";
import { hashEmbedFn, openRagStore, type NoxilRagEmbedFn, type NoxilRagStore } from "./store.js";
import { hashEmbed } from "./embed.js";

/** Process-wide RAG store singleton at <stateDir>/noxil/rag, per-user scoped rows. */

let cached: { dir: string; store: NoxilRagStore } | null = null;

export function getNoxilRagStore(env: NodeJS.ProcessEnv = process.env): NoxilRagStore {
  const dir = path.join(resolveStateDir(env), "noxil", "rag");
  if (!cached || cached.dir !== dir) {
    cached = { dir, store: openRagStore(dir) };
  }
  return cached.store;
}

/**
 * Embedder selection: if the caller has an enabled provider with capability "embed",
 * use it (BYOK quality); otherwise the free local hashing embedder (offline, zero cost).
 * Provider embeddings are resolved lazily by the handler layer (needs the key manager),
 * so the default export here is the free path.
 */
export const freeEmbedFn: NoxilRagEmbedFn = hashEmbedFn;

export function freeQueryEmbed(text: string): Promise<number[]> {
  return Promise.resolve(hashEmbed(text));
}
