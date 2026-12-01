import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Confined file operations for the Noxil coding workspace. Node-only, no dependencies.
 * Every path is a relative POSIX-style path under one root directory. Escapes (.., absolute paths,
 * symlinks pointing outside, symlinked components) are rejected. Writes can carry an expected hash
 * so an editor never overwrites a file the agent changed in the meantime.
 */
export class WorkspaceError extends Error {
  code: "invalid_path" | "outside_root" | "not_found" | "exists" | "conflict" | "too_large" | "not_text" | "protected" | "bad_request";
  detail: Record<string, unknown> | undefined;
  constructor(code: WorkspaceError["code"], message: string, detail?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.detail = detail;
  }
}

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_TREE_ENTRIES = 5000;
const SKIP_DIRS = new Set(["node_modules", ".git"]);
const MAX_SEGMENT = 255;
const MAX_PATH = 1024;

export function sha256(buf: Uint8Array | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** Normalizes a client path to safe segments. "" and "." mean the root. */
export function cleanRel(input: string | undefined): string[] {
  const raw = (input ?? "").replace(/\\/g, "/");
  if (raw.length > MAX_PATH || raw.includes("\0") || /[\u0001-\u001f]/.test(raw)) {
    throw new WorkspaceError("invalid_path", "invalid path");
  }
  if (raw.startsWith("/") || /^[A-Za-z]:/.test(raw)) {
    throw new WorkspaceError("outside_root", "absolute paths are not allowed");
  }
  const out: string[] = [];
  for (const seg of raw.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === ".." || seg.length > MAX_SEGMENT) throw new WorkspaceError("outside_root", "path escapes the workspace");
    out.push(seg);
  }
  return out;
}

async function realRoot(root: string): Promise<string> {
  try {
    return await fs.realpath(root);
  } catch {
    throw new WorkspaceError("not_found", "workspace root not found");
  }
}

/**
 * Resolves a relative path under the real root. Existing components must not be symlinks.
 * Returns the absolute path. For paths that do not exist yet, the nearest existing parent is checked.
 */
async function resolveInside(rootReal: string, segs: string[]): Promise<string> {
  let cur = rootReal;
  for (const seg of segs) {
    const next = path.join(cur, seg);
    let st;
    try {
      st = await fs.lstat(next);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        cur = next; // the rest does not exist yet; parents were verified
        continue;
      }
      throw new WorkspaceError("invalid_path", "cannot access path");
    }
    if (st.isSymbolicLink()) throw new WorkspaceError("outside_root", "symlinks are not allowed");
    cur = next;
  }
  if (cur !== rootReal && !cur.startsWith(rootReal + path.sep)) throw new WorkspaceError("outside_root", "path escapes the workspace");
  return cur;
}

export type TreeEntry = { path: string; name: string; kind: "file" | "directory"; size?: number; updatedAtMs?: number };

/** Lists a directory (depth 1) or a bounded recursive tree. Skips node_modules and .git contents. */
export async function listTree(root: string, rel = "", opts: { depth?: number } = {}): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
  const rootReal = await realRoot(root);
  const segs = cleanRel(rel);
  const base = await resolveInside(rootReal, segs);
  const maxDepth = Math.min(Math.max(opts.depth ?? 1, 1), 8);
  const entries: TreeEntry[] = [];
  let truncated = false;
  async function walk(dir: string, relSegs: string[], depth: number): Promise<void> {
    let names;
    try {
      names = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      throw new WorkspaceError("not_found", "directory not found");
    }
    names.sort((a, b) => (a.isDirectory() === b.isDirectory() ? a.name.localeCompare(b.name) : a.isDirectory() ? -1 : 1));
    for (const d of names) {
      if (d.isSymbolicLink()) continue;
      if (entries.length >= MAX_TREE_ENTRIES) { truncated = true; return; }
      const isDir = d.isDirectory();
      if (!isDir && !d.isFile()) continue;
      const childRel = [...relSegs, d.name];
      const st = await fs.stat(path.join(dir, d.name));
      entries.push({ path: childRel.join("/"), name: d.name, kind: isDir ? "directory" : "file", ...(isDir ? {} : { size: st.size }), updatedAtMs: Math.floor(st.mtimeMs) });
      if (isDir && depth < maxDepth && !SKIP_DIRS.has(d.name)) await walk(path.join(dir, d.name), childRel, depth + 1);
    }
  }
  const st = await fs.lstat(base).catch(() => null);
  if (!st || !st.isDirectory()) throw new WorkspaceError("not_found", "directory not found");
  await walk(base, segs, 1);
  return { entries, truncated };
}

function isTextBuffer(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

export async function readText(root: string, rel: string): Promise<{ path: string; content: string; hash: string; size: number; updatedAtMs: number }> {
  const rootReal = await realRoot(root);
  const segs = cleanRel(rel);
  if (!segs.length) throw new WorkspaceError("invalid_path", "a file path is required");
  const abs = await resolveInside(rootReal, segs);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new WorkspaceError("not_found", "file not found");
  if (st.size > MAX_FILE_BYTES) throw new WorkspaceError("too_large", "file is too large to edit", { size: st.size });
  const buf = await fs.readFile(abs);
  if (!isTextBuffer(buf)) throw new WorkspaceError("not_text", "binary or non-UTF-8 file");
  return { path: segs.join("/"), content: buf.toString("utf8"), hash: sha256(buf), size: st.size, updatedAtMs: Math.floor(st.mtimeMs) };
}

/**
 * Writes a text file. Without `expectedHash` the file must NOT exist yet (create). With `expectedHash` it
 * must exist and match (safe overwrite). Parent directories are created. Atomic via temp file + rename.
 */
export async function writeText(root: string, rel: string, content: string, opts: { expectedHash?: string } = {}): Promise<{ path: string; hash: string; size: number; created: boolean }> {
  const rootReal = await realRoot(root);
  const segs = cleanRel(rel);
  if (!segs.length) throw new WorkspaceError("invalid_path", "a file path is required");
  const buf = Buffer.from(content, "utf8");
  if (content.includes("\0")) throw new WorkspaceError("not_text", "content contains a NUL byte");
  if (buf.length > MAX_FILE_BYTES) throw new WorkspaceError("too_large", "content is too large", { size: buf.length });
  const abs = await resolveInside(rootReal, segs);
  const existing = await fs.lstat(abs).catch(() => null);
  if (existing && !existing.isFile()) throw new WorkspaceError("exists", "a directory exists at this path");
  if (existing) {
    if (opts.expectedHash === undefined) throw new WorkspaceError("exists", "file already exists");
    const cur = sha256(await fs.readFile(abs));
    if (cur !== opts.expectedHash) throw new WorkspaceError("conflict", "file changed since it was read", { currentHash: cur });
  } else if (opts.expectedHash !== undefined) {
    throw new WorkspaceError("not_found", "file not found");
  }
  await fs.mkdir(path.dirname(abs), { recursive: true });
  // re-verify the parent after creation (no symlink swapped in)
  await resolveInside(rootReal, segs.slice(0, -1));
  const tmp = path.join(path.dirname(abs), `.noxil-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.tmp`);
  await fs.writeFile(tmp, buf, { flag: "wx", mode: existing ? existing.mode & 0o777 : 0o644 });
  try {
    await fs.rename(tmp, abs);
  } catch (e) {
    await fs.rm(tmp, { force: true });
    throw e;
  }
  return { path: segs.join("/"), hash: sha256(buf), size: buf.length, created: !existing };
}

export async function makeDir(root: string, rel: string): Promise<{ path: string }> {
  const rootReal = await realRoot(root);
  const segs = cleanRel(rel);
  if (!segs.length) throw new WorkspaceError("invalid_path", "a directory path is required");
  const abs = await resolveInside(rootReal, segs);
  const st = await fs.lstat(abs).catch(() => null);
  if (st && !st.isDirectory()) throw new WorkspaceError("exists", "a file exists at this path");
  await fs.mkdir(abs, { recursive: true });
  await resolveInside(rootReal, segs);
  return { path: segs.join("/") };
}

export async function renamePath(root: string, from: string, to: string): Promise<{ from: string; to: string }> {
  const rootReal = await realRoot(root);
  const a = cleanRel(from);
  const b = cleanRel(to);
  if (!a.length || !b.length) throw new WorkspaceError("protected", "the workspace root cannot be moved");
  if (a[0] === ".git" || b[0] === ".git") throw new WorkspaceError("protected", ".git is protected");
  const absA = await resolveInside(rootReal, a);
  const absB = await resolveInside(rootReal, b);
  if (!(await fs.lstat(absA).catch(() => null))) throw new WorkspaceError("not_found", "source not found");
  if (absB === absA || absB.startsWith(absA + path.sep)) throw new WorkspaceError("bad_request", "cannot move into itself");
  if (await fs.lstat(absB).catch(() => null)) throw new WorkspaceError("exists", "destination exists");
  await fs.mkdir(path.dirname(absB), { recursive: true });
  await resolveInside(rootReal, b.slice(0, -1));
  await fs.rename(absA, absB);
  return { from: a.join("/"), to: b.join("/") };
}

export async function removePath(root: string, rel: string): Promise<{ path: string; removed: "file" | "directory" }> {
  const rootReal = await realRoot(root);
  const segs = cleanRel(rel);
  if (!segs.length) throw new WorkspaceError("protected", "the workspace root cannot be deleted");
  if (segs[0] === ".git") throw new WorkspaceError("protected", ".git is protected");
  const abs = await resolveInside(rootReal, segs);
  const st = await fs.lstat(abs).catch(() => null);
  if (!st) throw new WorkspaceError("not_found", "path not found");
  if (st.isDirectory()) await fs.rm(abs, { recursive: true });
  else await fs.unlink(abs);
  return { path: segs.join("/"), removed: st.isDirectory() ? "directory" : "file" };
}

export type SearchHit = { path: string; line: number; text: string };

/** Plain-text search (case-insensitive substring) over text files. Bounded in files, size and hits. */
export async function searchText(root: string, query: string, opts: { limit?: number } = {}): Promise<{ hits: SearchHit[]; truncated: boolean }> {
  if (!query || query.length > 200) throw new WorkspaceError("bad_request", "query must be 1-200 characters");
  const limit = Math.min(opts.limit ?? 100, 500);
  const q = query.toLowerCase();
  const { entries, truncated: treeTrunc } = await listTree(root, "", { depth: 8 });
  const hits: SearchHit[] = [];
  let truncated = treeTrunc;
  for (const e of entries) {
    if (e.kind !== "file" || (e.size ?? 0) > 512 * 1024) continue;
    if (e.path.split("/").some((s) => SKIP_DIRS.has(s))) continue;
    let r;
    try { r = await readText(root, e.path); } catch { continue; }
    const lines = r.content.split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i]!.toLowerCase().includes(q)) {
        if (hits.length >= limit) return { hits, truncated: true };
        hits.push({ path: e.path, line: i + 1, text: lines[i]!.slice(0, 300) });
      }
    }
  }
  return { hits, truncated };
}
