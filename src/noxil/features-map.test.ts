import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const doc = fs.readFileSync(path.join(root, "docs/noxil-features-backend-map.md"), "utf8");
const registry = ["core-descriptors.ts", "core-descriptors.appended.ts"]
  .map((f) => fs.readFileSync(path.join(root, "src/gateway/methods", f), "utf8"))
  .join("\n");
const extensionNames = fs.readFileSync(path.join(root, "extensions/deep-research/src/jobs.ts"), "utf8") + fs.readFileSync(path.join(root, "extensions/deep-research/index.ts"), "utf8");

describe("noxil features map", () => {
  it("only names methods that exist in the registry or the owning extension", () => {
    const names = [...new Set([...doc.matchAll(/`([a-z][A-Za-z]*(?:\.[A-Za-z0-9]+)+)`/g)].map((m) => m[1]!))];
    const missing: string[] = [];
    for (const n of names) {
      if (/\.(ts|md|json|mjs)$/.test(n)) continue;
      if (/^(details|model|goal)\./.test(n) || n === "screen.snapshot" || n === "computer.act") continue; // command names, not methods
      const inRegistry = registry.includes(`"${n}"`);
      const inExt = n.startsWith("deep-research.view") && extensionNames.includes(n.split(".").slice(0, 3).join("."));
      if (!inRegistry && !inExt) missing.push(n);
    }
    expect(missing).toEqual([]);
    expect(names.length).toBeGreaterThan(60);
  });
});
