// Verifies parsing of explicit NoxHub plugin specs.
import { describe, expect, it } from "vitest";
import { parseNoxHubPluginSpec } from "./noxhub-spec.js";

describe("noxhub plugin specs", () => {
  it("parses explicit NoxHub package specs", () => {
    expect(parseNoxHubPluginSpec("noxhub:demo")).toEqual({
      name: "demo",
    });
    expect(parseNoxHubPluginSpec("noxhub:demo@1.2.3")).toEqual({
      name: "demo",
      version: "1.2.3",
    });
    expect(parseNoxHubPluginSpec("noxhub:@scope/pkg")).toEqual({
      name: "@scope/pkg",
    });
    expect(parseNoxHubPluginSpec("noxhub:@scope/pkg@1.2.3")).toEqual({
      name: "@scope/pkg",
      version: "1.2.3",
    });
    expect(parseNoxHubPluginSpec("noxhub:demo@")).toBeNull();
    expect(parseNoxHubPluginSpec("noxhub:@scope/pkg@")).toBeNull();
    expect(parseNoxHubPluginSpec("@scope/pkg")).toBeNull();
  });
});
