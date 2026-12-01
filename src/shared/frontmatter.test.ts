import { expectDefined } from "@noxil/normalization-core";
import { describe, expect, it, test } from "vitest";
import {
  applyNoxilManifestInstallCommonFields,
  parseFrontmatterBool,
  parseNoxilManifestInstallBase,
  resolveNoxilManifestBlock,
  resolveNoxilManifestInstall,
  resolveNoxilManifestOs,
  resolveNoxilManifestRequires,
} from "./frontmatter.js";

describe("shared/frontmatter", () => {
  test("parseFrontmatterBool respects explicit values and fallback", () => {
    expect(parseFrontmatterBool("true", false)).toBe(true);
    expect(parseFrontmatterBool("false", true)).toBe(false);
    expect(parseFrontmatterBool(undefined, true)).toBe(true);
    expect(parseFrontmatterBool("maybe", false)).toBe(false);
  });

  test("resolveNoxilManifestBlock returns undefined for invalid input", () => {
    expect(resolveNoxilManifestBlock({ frontmatter: {} })).toBeUndefined();
    expect(
      resolveNoxilManifestBlock({ frontmatter: { metadata: "not-json5" } }),
    ).toBeUndefined();
    expect(resolveNoxilManifestBlock({ frontmatter: { metadata: "123" } })).toBeUndefined();
    expect(resolveNoxilManifestBlock({ frontmatter: { metadata: "[]" } })).toBeUndefined();
    expect(
      resolveNoxilManifestBlock({ frontmatter: { metadata: "{ nope: { a: 1 } }" } }),
    ).toBeUndefined();
  });

  it("normalizes manifest requirement and os lists", () => {
    expect(
      resolveNoxilManifestRequires({
        requires: {
          bins: "bun, node",
          anyBins: [" ffmpeg ", ""],
          env: ["NOXIL_TOKEN", " NOXIL_URL "],
          config: null,
        },
      }),
    ).toEqual({
      bins: ["bun", "node"],
      anyBins: ["ffmpeg"],
      env: ["NOXIL_TOKEN", "NOXIL_URL"],
      config: [],
    });
    expect(resolveNoxilManifestRequires({})).toBeUndefined();
    expect(resolveNoxilManifestOs({ os: [" darwin ", "linux", ""] })).toEqual([
      "darwin",
      "linux",
    ]);
  });

  it("parses and applies install common fields", () => {
    const raw = { type: " Brew ", id: "brew.git", label: "Git", bins: [" git ", "git"] };
    const expectedRaw = structuredClone(raw);
    const parsed = parseNoxilManifestInstallBase(raw, ["brew", "npm"]);
    const common = { id: "brew.git", label: "Git", bins: ["git", "git"] };
    expect(parsed).toEqual({ raw: expectedRaw, kind: "brew", ...common });
    expect(parseNoxilManifestInstallBase({ kind: "bad" }, ["brew"])).toBeUndefined();
    expect(
      applyNoxilManifestInstallCommonFields<{
        extra: boolean;
        id?: string;
        label?: string;
        bins?: string[];
      }>({ extra: true }, expectDefined(parsed, "manifest install base")),
    ).toEqual({ extra: true, ...common });
  });

  it("prefers explicit kind, ignores invalid common fields, and leaves missing ones untouched", () => {
    const raw = { kind: " npm ", type: "brew", id: 42, label: null, bins: [" ", ""] };
    const expectedRaw = structuredClone(raw);
    const parsed = parseNoxilManifestInstallBase(raw, ["brew", "npm"]);
    expect(parsed).toEqual({ raw: expectedRaw, kind: "npm" });
    expect(
      applyNoxilManifestInstallCommonFields(
        { id: "keep", label: "Keep", bins: ["bun"] },
        parsed!,
      ),
    ).toEqual({ id: "keep", label: "Keep", bins: ["bun"] });
  });

  it("maps install entries through the parser and filters rejected specs", () => {
    const keep = { id: "keep" };
    expect(
      resolveNoxilManifestInstall({ install: [keep, { id: "drop" }, "bad"] }, (entry) =>
        entry === keep ? { id: "keep" } : undefined,
      ),
    ).toEqual([{ id: "keep" }]);
  });
});
