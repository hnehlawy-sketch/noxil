import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { NoxilConfig } from "../../../config/types.noxil.js";
import { validateConfigObjectWithPlugins } from "../../../config/validation.js";
import { createPluginCache, withPluginCache } from "../../../plugins/plugin-cache.js";
import { maybeRepairInvalidPluginConfig } from "./invalid-plugin-config.js";
import { findDoctorLegacyConfigIssues } from "./legacy-config-issues.js";

afterEach(() => vi.unstubAllEnvs());

it.each([true, false])(
  "preserves retired AgentsAPI ownership through Doctor repair when enabled=%s",
  (enabled) => {
    vi.stubEnv("NOXIL_BUNDLED_PLUGINS_DIR", path.resolve("extensions"));
    vi.stubEnv("NOXIL_TEST_TRUST_BUNDLED_PLUGINS_DIR", "1");
    vi.stubEnv("NOXIL_DISABLE_BUNDLED_PLUGINS", undefined);
    const config: NoxilConfig = {
      plugins: {
        allow: ["agentsapi"],
        entries: {
          agentsapi: {
            enabled,
            config: { environment: "self_hosted", executorController: "original-controller" },
          },
        },
      },
    };
    const before = structuredClone(config);
    withPluginCache(createPluginCache(), () => {
      expect(findDoctorLegacyConfigIssues(config)).toContainEqual(
        expect.objectContaining({
          path: "plugins.entries.agentsapi.config.executorController",
          message: expect.stringContaining("previous Noxil version"),
        }),
      );
      if (enabled) {
        expect(validateConfigObjectWithPlugins(config).ok).toBe(false);
      }
      expect(maybeRepairInvalidPluginConfig(config)).toEqual({ config: before, changes: [] });
    });
    expect(config).toEqual(before);
  },
);
