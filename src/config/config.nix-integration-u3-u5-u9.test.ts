import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveConfigPathCandidate } from "./config.js";
import { withTempHome } from "./test-helpers.js";

describe("Nix integration config selection", () => {
  it("expands ~ in NOXIL_CONFIG_PATH override", async () => {
    await withTempHome(async (home) => {
      expect(
        resolveConfigPathCandidate(
          { NOXIL_HOME: home, NOXIL_CONFIG_PATH: "~/.noxil/custom.json" },
          () => home,
        ),
      ).toBe(path.join(home, ".noxil", "custom.json"));
    });
  });
});
