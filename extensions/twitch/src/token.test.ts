import { afterEach, describe, expect, it } from "vitest";
import type { NoxilConfig } from "../api.js";
import { makeTwitchChannelTestConfig } from "./test-fixtures.js";
import { resolveTwitchToken } from "./token.js";

describe("token", () => {
  const originalAccessToken = process.env.NOXIL_TWITCH_ACCESS_TOKEN;

  // Simplified single-account config
  const mockSimplifiedConfig = makeTwitchChannelTestConfig({
    username: "testbot",
    accessToken: "oauth:config-token",
  }) as unknown as NoxilConfig;

  afterEach(() => {
    if (originalAccessToken === undefined) {
      delete process.env.NOXIL_TWITCH_ACCESS_TOKEN;
    } else {
      process.env.NOXIL_TWITCH_ACCESS_TOKEN = originalAccessToken;
    }
  });

  describe("resolveTwitchToken", () => {
    it("should prioritize config token over env var (simplified config)", () => {
      process.env.NOXIL_TWITCH_ACCESS_TOKEN = "oauth:env-token";

      const result = resolveTwitchToken(mockSimplifiedConfig, "default");

      // Config token should be used even if env var exists
      expect(result.token).toBe("oauth:config-token");
    });

    it("should use env var when config token is empty (simplified config)", () => {
      process.env.NOXIL_TWITCH_ACCESS_TOKEN = "oauth:env-token";

      const configWithEmptyToken = makeTwitchChannelTestConfig({
        username: "testbot",
        accessToken: "",
      }) as unknown as NoxilConfig;

      const result = resolveTwitchToken(configWithEmptyToken, "default");

      expect(result.token).toBe("oauth:env-token");
    });

    it("should not use env var for non-default accounts (multi-account)", () => {
      process.env.NOXIL_TWITCH_ACCESS_TOKEN = "oauth:env-token";

      const configWithoutToken = makeTwitchChannelTestConfig({
        accounts: {
          secondary: {
            username: "secondary",
            accessToken: "",
          },
        },
      }) as unknown as NoxilConfig;

      const result = resolveTwitchToken(configWithoutToken, "secondary");

      // Non-default accounts shouldn't use env var
      expect(result.token).toBe("");
    });
  });
});
