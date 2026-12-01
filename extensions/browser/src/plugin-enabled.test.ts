import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { describe, expect, it } from "vitest";
import { resolveBrowserPluginEnableState } from "./plugin-enabled.js";

describe("resolveBrowserPluginEnableState", () => {
  it("respects explicit plugin disablement", () => {
    expect(
      resolveBrowserPluginEnableState({
        plugins: {
          entries: {
            browser: {
              enabled: false,
            },
          },
        },
      } as NoxilConfig),
    ).toEqual({ enabled: false, reason: "disabled in config" });
  });
});
