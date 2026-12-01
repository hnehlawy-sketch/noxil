import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chunkText } from "./chunk.js";
import { cosine, hashEmbed } from "./embed.js";
import { hashEmbedFn, NoxilRagError, openRagStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-rag-test-"));

describe("chunkText", () => {
  it("splits on paragraphs and caps size with overlap", () => {
    const text = Array.from({ length: 10 }, (_, i) => `Paragraph ${i} with some words.`).join("\n\n");
    const chunks = chunkText(text, { maxChars: 120, overlapChars: 20 });
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.text.length <= 120)).toBe(true);
    expect(chunks[0]!.index).toBe(0);
  });
  it("hard-splits oversized paragraphs", () => {
    const chunks = chunkText("x".repeat(5000), { maxChars: 1000, overlapChars: 100 });
    expect(chunks.length).toBeGreaterThanOrEqual(5);
  });
});

describe("hashEmbed", () => {
  it("is deterministic, normalized, and similarity-sane", () => {
    const a = hashEmbed("the user prefers dark mode");
    const b = hashEmbed("the user prefers dark mode");
    const c = hashEmbed("dark mode preference of the user");
    const d = hashEmbed("quantum chromodynamics lattice");
    expect(a).toEqual(b);
    expect(Math.sqrt(a.reduce((s, x) => s + x * x, 0))).toBeCloseTo(1, 5);
    expect(cosine(a, c)).toBeGreaterThan(0.5);
    expect(cosine(a, d)).toBeLessThan(0.3);
  });
});

describe("rag store", () => {
  it("addSource indexes chunks and query retrieves the right one (free hash path)", async () => {
    const s = openRagStore(tmp());
    await s.addSource("u1", { title: "notes", text: "The deploy runbook says: restart the gateway, then clear the CDN cache.\n\nLunch menu is irrelevant.", origin: "text" }, hashEmbedFn);
    await s.addSource("u1", { title: "billing", text: "Invoices are due on the first of the month.", origin: "text" }, hashEmbedFn);
    const hits = await s.query("u1", "how do I restart the gateway?");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.source.title).toBe("notes");
    expect(hits[0]!.chunk.text).toContain("restart the gateway");
    expect(hits[0]!.chunk.vector).toEqual([]); // vectors never leave the store on query results
  });

  it("scopes sources per user", async () => {
    const s = openRagStore(tmp());
    await s.addSource("u1", { title: "secret", text: "user one private notes about salary", origin: "text" }, hashEmbedFn);
    expect(s.sources("u2")).toEqual([]);
    expect(await s.query("u2", "salary")).toEqual([]);
    expect(s.stats("u2").sources).toBe(0);
  });

  it("re-adding the same title re-indexes instead of duplicating", async () => {
    const s = openRagStore(tmp());
    const a = await s.addSource("u1", { title: "doc", text: "version one text", origin: "text" }, hashEmbedFn);
    const b = await s.addSource("u1", { title: "doc", text: "version two text", origin: "text" }, hashEmbedFn);
    expect(b.id).toBe(a.id);
    expect(s.sources("u1").length).toBe(1);
    const hits = await s.query("u1", "version");
    expect(hits.every((h) => h.chunk.text.includes("two"))).toBe(true);
  });

  it("removeSource deletes chunks too; stats reflect it", async () => {
    const s = openRagStore(tmp());
    const src = await s.addSource("u1", { title: "doc", text: "some text here", origin: "text" }, hashEmbedFn);
    expect(s.removeSource("u1", src.id)).toBe(true);
    expect(s.stats("u1").chunks).toBe(0);
    expect(s.removeSource("u1", src.id)).toBe(false);
  });

  it("rejects empty/oversized input and empty queries", async () => {
    const s = openRagStore(tmp());
    await expect(s.addSource("u1", { title: "", text: "x", origin: "text" }, hashEmbedFn)).rejects.toMatchObject({ code: "invalid_params" });
    await expect(s.addSource("u1", { title: "t", text: "  ", origin: "text" }, hashEmbedFn)).rejects.toMatchObject({ code: "invalid_params" });
    await expect(s.addSource("u1", { title: "t", text: "x".repeat(2_000_001), origin: "text" }, hashEmbedFn)).rejects.toMatchObject({ code: "too_large" });
    await expect(s.query("u1", "")).rejects.toMatchObject({ code: "invalid_params" });
    expect(NoxilRagError).toBeDefined();
  });

  it("embedder filter keeps vector spaces separate", async () => {
    const s = openRagStore(tmp());
    await s.addSource("u1", { title: "hashed", text: "alpha beta gamma", origin: "text" }, hashEmbedFn);
    const fakeProviderEmbed = async (texts: string[]) => ({ vectors: texts.map(() => [1, 0, 0]), embedder: "prov:model-x" });
    await s.addSource("u1", { title: "provider", text: "alpha beta gamma", origin: "text" }, fakeProviderEmbed);
    const hashHits = await s.query("u1", "alpha", { embedder: "hash" });
    expect(hashHits.length).toBe(1);
    expect(hashHits[0]!.source.title).toBe("hashed");
    const provHits = await s.query("u1", "alpha", { embedder: "prov:model-x" }, async () => [1, 0, 0]);
    expect(provHits.length).toBe(1);
    expect(provHits[0]!.source.title).toBe("provider");
  });

  it("persists across opens", async () => {
    const dir = tmp();
    const s1 = openRagStore(dir);
    await s1.addSource("u1", { title: "doc", text: "persistent text", origin: "text" }, hashEmbedFn);
    const s2 = openRagStore(dir);
    expect(s2.sources("u1").length).toBe(1);
    expect((await s2.query("u1", "persistent")).length).toBe(1);
  });
});
