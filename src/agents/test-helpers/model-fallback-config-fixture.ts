/** Model-selection config fixtures for fallback and off-catalog routes. */
import type { NoxilConfig } from "../../config/types.noxil.js";

export function createFixtureRouteModels(): NoxilConfig["models"] {
  return {
    providers: {
      "fixture-route": {
        api: "openai-responses",
        baseUrl: "https://fixture.invalid/v1",
        models: [],
      },
    },
  };
}

export function makeModelFallbackCfg(overrides: Partial<NoxilConfig> = {}): NoxilConfig {
  return {
    agents: {
      defaults: {
        model: {
          primary: "openai/gpt-4.1-mini",
          fallbacks: ["anthropic/claude-haiku-3-5"],
        },
      },
    },
    ...overrides,
  } as NoxilConfig;
}

export function createModelFallbackConfig(primary: string, fallbacks: string[]): NoxilConfig {
  return {
    agents: {
      defaults: {
        model: { primary, fallbacks },
      },
    },
  };
}

export function createFixtureProviderModels(baseUrl: string): NoxilConfig["models"] {
  return { providers: { fixture: { api: "openai-completions", baseUrl, models: [] } } };
}
