import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openNoxilNotices } from "./notices.js";

const dirs: string[] = [];
const tmp = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-notices-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("noxil notices", () => {
  it("lists nothing when no copy happened", () => {
    expect(openNoxilNotices(tmp()).list()).toEqual([]);
  });
  it("lists the notice after it is added, once", () => {
    const n = openNoxilNotices(tmp());
    expect(n.add("a", "hello")).toBe(true);
    expect(n.add("a", "hello again")).toBe(false);
    expect(n.list()).toEqual([{ id: "a", text: "hello" }]);
  });
  it("dismiss hides it and it stays dismissed, even if re-added", () => {
    const dir = tmp();
    const n = openNoxilNotices(dir);
    n.add("a", "hello");
    expect(n.dismiss("a")).toBe(true);
    expect(n.list()).toEqual([]);
    expect(openNoxilNotices(dir).add("a", "hello")).toBe(false);
    expect(openNoxilNotices(dir).list()).toEqual([]);
  });
  it("dismiss of an unknown id returns false", () => {
    expect(openNoxilNotices(tmp()).dismiss("nope")).toBe(false);
  });
});
