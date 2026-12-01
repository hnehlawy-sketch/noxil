import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanRel, listTree, makeDir, readText, removePath, renamePath, searchText, writeText, WorkspaceError, sha256 } from "./ops.js";

let root = "";
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "noxil-ws-"));
});
const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return e instanceof WorkspaceError ? e.code : "other:" + String(e); }
};

describe("noxil workspace ops", () => {
  it("rejects traversal and absolute paths", () => {
    expect(() => cleanRel("../x")).toThrow();
    expect(() => cleanRel("a/../../x")).toThrow();
    expect(() => cleanRel("/etc/passwd")).toThrow();
    expect(() => cleanRel("C:\\x")).toThrow();
    expect(cleanRel("a//b/./c")).toEqual(["a", "b", "c"]);
  });
  it("creates, reads, and safely overwrites", async () => {
    const w = await writeText(root, "src/app.js", "console.log(1)");
    expect(w.created).toBe(true);
    expect(await code(writeText(root, "src/app.js", "x"))).toBe("exists");
    const r = await readText(root, "src/app.js");
    expect(r.content).toBe("console.log(1)");
    expect(r.hash).toBe(sha256("console.log(1)"));
    expect(await code(writeText(root, "src/app.js", "stale", { expectedHash: "0".repeat(64) }))).toBe("conflict");
    const w2 = await writeText(root, "src/app.js", "v2", { expectedHash: r.hash });
    expect(w2.created).toBe(false);
    expect((await readText(root, "src/app.js")).content).toBe("v2");
    expect(await code(writeText(root, "nope.txt", "x", { expectedHash: r.hash }))).toBe("not_found");
    const left = (await fs.readdir(path.join(root, "src"))).filter((n) => n.endsWith(".tmp"));
    expect(left).toEqual([]);
  });
  it("blocks symlink escapes in files and parents", async () => {
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "noxil-out-"));
    await fs.writeFile(path.join(outside, "secret.txt"), "s");
    await fs.symlink(outside, path.join(root, "link"));
    await fs.symlink(path.join(outside, "secret.txt"), path.join(root, "f.txt"));
    expect(await code(readText(root, "link/secret.txt"))).toBe("outside_root");
    expect(await code(readText(root, "f.txt"))).toBe("outside_root");
    expect(await code(writeText(root, "link/new.txt", "x"))).toBe("outside_root");
    expect(await code(removePath(root, "link/secret.txt"))).toBe("outside_root");
    expect((await fs.readFile(path.join(outside, "secret.txt"), "utf8"))).toBe("s");
    const t = await listTree(root, "", { depth: 2 });
    expect(t.entries.some((e) => e.name === "link" || e.name === "f.txt")).toBe(false);
  });
  it("limits size and refuses binary", async () => {
    expect(await code(writeText(root, "big.txt", "a".repeat(2 * 1024 * 1024 + 1)))).toBe("too_large");
    expect(await code(writeText(root, "n.txt", "a\0b"))).toBe("not_text");
    await fs.writeFile(path.join(root, "bin.dat"), Buffer.from([0xff, 0xfe, 0, 1]));
    expect(await code(readText(root, "bin.dat"))).toBe("not_text");
  });
  it("lists a tree, skipping node_modules contents", async () => {
    await writeText(root, "a/b/c.txt", "1");
    await writeText(root, "node_modules/x/index.js", "1");
    await writeText(root, "z.txt", "1");
    const t = await listTree(root, "", { depth: 4 });
    const p = t.entries.map((e) => e.path);
    expect(p).toContain("a/b/c.txt");
    expect(p).toContain("node_modules");
    expect(p).not.toContain("node_modules/x");
    expect(p.indexOf("a")).toBeLessThan(p.indexOf("z.txt"));
    expect(await code(listTree(root, "missing"))).toBe("not_found");
  });
  it("mkdir, rename, remove with protections", async () => {
    await makeDir(root, "d/e");
    await writeText(root, "d/e/f.txt", "1");
    await renamePath(root, "d/e/f.txt", "g/h.txt");
    expect((await readText(root, "g/h.txt")).content).toBe("1");
    expect(await code(renamePath(root, "g", "g/inner"))).toBe("bad_request");
    await writeText(root, "x.txt", "1");
    expect(await code(renamePath(root, "x.txt", "g/h.txt"))).toBe("exists");
    await fs.mkdir(path.join(root, ".git"));
    expect(await code(removePath(root, ".git"))).toBe("protected");
    expect(await code(removePath(root, ""))).toBe("protected");
    expect((await removePath(root, "g")).removed).toBe("directory");
    expect(await code(removePath(root, "g"))).toBe("not_found");
  });
  it("searches text", async () => {
    await writeText(root, "a.js", "const Hello = 1;\nconst b = 2;");
    await writeText(root, "node_modules/p/i.js", "hello");
    const r = await searchText(root, "hello");
    expect(r.hits).toEqual([{ path: "a.js", line: 1, text: "const Hello = 1;" }]);
  });
});
