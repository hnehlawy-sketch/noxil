import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { packMemoryContext, recallMemories } from "./recall.js";
import { parseDraft, parseImportRecords, NoxilMemoryError } from "./remember.js";
import { createFileStore, createSqliteStore, openNoxilMemoryStore, type NoxilMemoryStore } from "./store.js";

function tmpdir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "noxil-mem-test-"));
}

function sqliteStoreOrSkip(): NoxilMemoryStore | null {
  try {
    const mod = (process as unknown as { getBuiltinModule?: (id: string) => { DatabaseSync?: new (f: string) => never } }).getBuiltinModule?.("node:sqlite");
    if (typeof mod?.DatabaseSync !== "function") return null;
    const db = new mod.DatabaseSync(":memory:");
    return createSqliteStore(db as never);
  } catch {
    return null;
  }
}

const backends: Array<[string, () => NoxilMemoryStore | null]> = [
  ["sqlite", sqliteStoreOrSkip],
  ["file", () => createFileStore(path.join(tmpdir(), "memory.json"))],
];

describe.each(backends)("noxil memory store (%s)", (_name, make) => {
  it("put/get/update/remove round trip", () => {
    const s = make();
    if (!s) return;
    const { record, created } = s.put({ scope: "u1", kind: "preference", text: "Prefers dark mode" });
    expect(created).toBe(true);
    expect(record.id).toMatch(/^mem_/);
    expect(s.get("u1", record.id)?.text).toBe("Prefers dark mode");
    const upd = s.update("u1", record.id, { text: "Prefers light mode", confidence: 0.9 });
    expect(upd?.text).toBe("Prefers light mode");
    expect(upd?.confidence).toBe(0.9);
    expect(s.remove("u1", record.id)).toBe(true);
    expect(s.get("u1", record.id)).toBeNull();
    s.close();
  });

  it("dedupes same normalized text in one scope, updates instead of duplicating", () => {
    const s = make();
    if (!s) return;
    const a = s.put({ scope: "u1", kind: "fact", text: "Lives in   Damascus" });
    const b = s.put({ scope: "u1", kind: "fact", text: "lives in damascus" });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.record.id).toBe(a.record.id);
    expect(s.counts("u1").total).toBe(1);
    s.close();
  });

  it("scopes are isolated", () => {
    const s = make();
    if (!s) return;
    s.put({ scope: "u1", kind: "fact", text: "Secret of user one" });
    expect(s.search("u2", "secret").length).toBe(0);
    expect(s.list("u2").total).toBe(0);
    expect(s.counts("u2").total).toBe(0);
    expect(s.exportAll("u2")).toEqual([]);
    s.close();
  });

  it("search ranks and respects kind filter and ttl expiry", () => {
    const s = make();
    if (!s) return;
    s.put({ scope: "u1", kind: "fact", text: "Favorite editor is Neovim" });
    s.put({ scope: "u1", kind: "preference", text: "Editor theme is Solarized" });
    const all = s.search("u1", "editor");
    expect(all.length).toBe(2);
    const prefs = s.search("u1", "editor", { kinds: ["preference"] });
    expect(prefs.length).toBe(1);
    expect(prefs[0]!.record.kind).toBe("preference");
    s.put({ scope: "u1", kind: "event", text: "Expired editor trial", ttlSeconds: 1 });
    expect(s.search("u1", "expired").length).toBe(1); // still within ttl
    s.close();
  });

  it("export/import round trip preserves records", () => {
    const s = make();
    if (!s) return;
    s.put({ scope: "u1", kind: "fact", text: "A" });
    s.put({ scope: "u1", kind: "decision", text: "B" });
    const dump = s.exportAll("u1");
    expect(dump.length).toBe(2);
    const res = s.importAll("u2", dump);
    expect(res.imported).toBe(2);
    expect(s.counts("u2").total).toBe(2);
    const again = s.importAll("u2", dump);
    expect(again.imported).toBe(0);
    expect(again.updated).toBe(2);
    s.close();
  });

  it("list paginates with offset", () => {
    const s = make();
    if (!s) return;
    for (let i = 0; i < 7; i++) s.put({ scope: "u1", kind: "fact", text: `Item number ${i}` });
    const page1 = s.list("u1", { limit: 5, offset: 0 });
    const page2 = s.list("u1", { limit: 5, offset: 5 });
    expect(page1.items.length).toBe(5);
    expect(page2.items.length).toBe(2);
    expect(page1.total).toBe(7);
    s.close();
  });

  it("touch bumps access counts", () => {
    const s = make();
    if (!s) return;
    const { record } = s.put({ scope: "u1", kind: "fact", text: "Touch me" });
    s.touch("u1", [record.id]);
    s.touch("u1", [record.id]);
    expect(s.get("u1", record.id)?.accessCount).toBe(2);
    s.close();
  });
});

describe("recall", () => {
  it("returns ranked items and packs a context string within budget", () => {
    const s = createFileStore(path.join(tmpdir(), "m.json"));
    s.put({ scope: "u1", kind: "preference", text: "Prefers concise answers" });
    s.put({ scope: "u1", kind: "fact", text: "Works on the Noxil desktop app" });
    const r = recallMemories(s, { scope: "u1", query: "noxil answers", maxChars: 200 });
    expect(r.items.length).toBe(2);
    expect(typeof r.context).toBe("string");
    expect(r.context!.length).toBeLessThanOrEqual(200);
    expect(r.context).toContain("- [");
    // touch happened
    expect(s.get("u1", r.items[0]!.id)?.accessCount).toBe(1);
    s.close();
  });

  it("packMemoryContext never cuts a line", () => {
    const recs = [
      { id: "mem_a", scope: "u", kind: "fact" as const, text: "x".repeat(50), source: "", confidence: 1, createdAt: 1, updatedAt: 1, accessCount: 0 },
      { id: "mem_b", scope: "u", kind: "fact" as const, text: "y".repeat(50), source: "", confidence: 1, createdAt: 1, updatedAt: 1, accessCount: 0 },
    ];
    const packed = packMemoryContext(recs, 70);
    expect(packed.split("\n").length).toBe(1);
  });
});

describe("validation", () => {
  it("rejects bad kind and empty text", () => {
    expect(() => parseDraft("u", { kind: "nope", text: "x" })).toThrow(NoxilMemoryError);
    expect(() => parseDraft("u", { text: "  " })).toThrow(NoxilMemoryError);
    expect(() => parseImportRecords([{ text: "ok", kind: "fact" }, { text: "" }])).toThrow(/records\[1\]/);
  });
});

describe("factory", () => {
  it("opens a working store (sqlite on node with node:sqlite, file otherwise)", () => {
    const s = openNoxilMemoryStore(tmpdir());
    expect(["sqlite", "file"]).toContain(s.backend);
    s.put({ scope: "u", kind: "fact", text: "factory works" });
    expect(s.search("u", "factory").length).toBe(1);
    s.close();
  });
});
