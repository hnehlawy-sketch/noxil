import { describe, expect, it } from "vitest";
import {
  noxilNpmPrepublishVerifyUsage,
  parseNoxilNpmPrepublishVerifyArgs,
  usesPreparedLocalDependencyInstall,
} from "../scripts/noxil-npm-prepublish-verify.ts";

describe("parseNoxilNpmPrepublishVerifyArgs", () => {
  it("supports help, optional versions, and package-manager separators", () => {
    expect(parseNoxilNpmPrepublishVerifyArgs(["--help"])).toEqual({
      dependencyTarballPaths: [],
      help: true,
      tarballPath: "",
    });
    expect(parseNoxilNpmPrepublishVerifyArgs(["noxil.tgz"])).toEqual({
      dependencyTarballPaths: [],
      help: false,
      tarballPath: "noxil.tgz",
    });
    expect(parseNoxilNpmPrepublishVerifyArgs(["--", "noxil.tgz", "2026.3.23"])).toEqual({
      dependencyTarballPaths: [],
      expectedVersion: "2026.3.23",
      help: false,
      tarballPath: "noxil.tgz",
    });
  });

  it("rejects missing, option-like, and extra arguments before installing", () => {
    expect(() => parseNoxilNpmPrepublishVerifyArgs([])).toThrow(
      noxilNpmPrepublishVerifyUsage(),
    );
    expect(() => parseNoxilNpmPrepublishVerifyArgs(["--tag"])).toThrow(
      "Unknown noxil npm prepublish verifier option: --tag",
    );
    expect(() => parseNoxilNpmPrepublishVerifyArgs(["noxil.tgz", "--tag"])).toThrow(
      "Unknown noxil npm prepublish verifier option: --tag",
    );
    expect(
      parseNoxilNpmPrepublishVerifyArgs(["noxil.tgz", "2026.3.23", "llm-core.tgz", "ai.tgz"]),
    ).toEqual({
      dependencyTarballPaths: ["llm-core.tgz", "ai.tgz"],
      expectedVersion: "2026.3.23",
      help: false,
      tarballPath: "noxil.tgz",
    });
    expect(() =>
      parseNoxilNpmPrepublishVerifyArgs(["noxil.tgz", "2026.3.23", "--bad"]),
    ).toThrow("Invalid dependency tarball path: --bad");
  });
});

describe("usesPreparedLocalDependencyInstall", () => {
  it("uses the prepared local project only for the single AI tarball release path", () => {
    expect(usesPreparedLocalDependencyInstall(0)).toBe(false);
    expect(usesPreparedLocalDependencyInstall(1)).toBe(true);
    expect(usesPreparedLocalDependencyInstall(2)).toBe(false);
  });
});
