import { describe, expect, it } from "vitest";
import {
  applyFallbackChain,
  MAX_FALLBACKS,
  NoxilFallbackError,
  noxilAgentExists,
  parseFallbackChainParams,
  readFallbackChain,
} from "./chain.js";
import type { NoxilConfig } from "../../config/types.noxil.js";

const cfgWithAgent = (model?: unknown): NoxilConfig =>
  ({
    agents: {
      entries: {
        main: {
          ...(model !== undefined ? { model } : {}),
        },
      },
    },
  }) as unknown as NoxilConfig;

describe("parseFallbackChainParams", () => {
  it("accepts a valid chain and trims ids", () => {
    expect(
      parseFallbackChainParams({
        agentId: "main",
        primary: " openai/gpt-5 ",
        fallbacks: ["anthropic/claude-opus-4", "ollama/qwen3:8b"],
      }),
    ).toEqual({
      agentId: "main",
      primary: "openai/gpt-5",
      fallbacks: ["anthropic/claude-opus-4", "ollama/qwen3:8b"],
    });
  });

  it("rejects a missing agentId", () => {
    expect(() => parseFallbackChainParams({ primary: "openai/gpt-5", fallbacks: [] })).toThrow(
      NoxilFallbackError,
    );
  });

  it("rejects ids that are not provider/model", () => {
    for (const bad of ["", "   ", "gpt-5", "openai/", "/gpt-5", 42]) {
      expect(() =>
        parseFallbackChainParams({ agentId: "main", primary: bad, fallbacks: [] }),
      ).toThrow(NoxilFallbackError);
    }
  });

  it("rejects duplicates inside fallbacks", () => {
    expect(() =>
      parseFallbackChainParams({
        agentId: "main",
        primary: "openai/gpt-5",
        fallbacks: ["ollama/qwen3:8b", "ollama/qwen3:8b"],
      }),
    ).toThrow(/duplicate/);
  });

  it("rejects primary repeated in fallbacks", () => {
    expect(() =>
      parseFallbackChainParams({
        agentId: "main",
        primary: "openai/gpt-5",
        fallbacks: ["openai/gpt-5"],
      }),
    ).toThrow(/repeated/);
  });

  it("rejects more than MAX_FALLBACKS entries", () => {
    const fallbacks = Array.from({ length: MAX_FALLBACKS + 1 }, (_, i) => `p${i}/m`);
    expect(() =>
      parseFallbackChainParams({ agentId: "main", primary: "openai/gpt-5", fallbacks }),
    ).toThrow(/at most/);
  });
});

describe("readFallbackChain", () => {
  it("reads the object form", () => {
    const cfg = cfgWithAgent({ primary: "openai/gpt-5", fallbacks: ["ollama/qwen3:8b"] });
    expect(readFallbackChain(cfg, "main")).toEqual({
      primary: "openai/gpt-5",
      fallbacks: ["ollama/qwen3:8b"],
    });
  });

  it("reads the string form as primary with no fallbacks", () => {
    expect(readFallbackChain(cfgWithAgent("openai/gpt-5"), "main")).toEqual({
      primary: "openai/gpt-5",
      fallbacks: [],
    });
  });

  it("falls back to roster defaults when the agent has no model override", () => {
    const cfg = {
      agents: {
        defaults: { model: { primary: "google/gemini-3-pro", fallbacks: [] } },
        entries: { main: {} },
      },
    } as unknown as NoxilConfig;
    expect(readFallbackChain(cfg, "main").primary).toBe("google/gemini-3-pro");
  });

  it("returns nulls when nothing is configured", () => {
    expect(readFallbackChain(cfgWithAgent(), "main")).toEqual({ primary: null, fallbacks: [] });
  });
});

describe("applyFallbackChain", () => {
  it("writes the object model onto the configured agent and keeps other fields", () => {
    const cfg = {
      agents: {
        entries: {
          main: { name: "Main", model: "openai/gpt-4o" },
          second: {},
        },
      },
    } as unknown as NoxilConfig;
    applyFallbackChain(cfg, "main", { primary: "openai/gpt-5", fallbacks: ["ollama/qwen3:8b"] });
    const entries = (cfg.agents as Record<string, unknown>).entries as Record<
      string,
      Record<string, unknown>
    >;
    expect(entries.main).toMatchObject({
      name: "Main",
      model: { primary: "openai/gpt-5", fallbacks: ["ollama/qwen3:8b"] },
    });
    expect(entries.second).toEqual({});
  });

  it("throws not_found for an unknown agent", () => {
    expect(() =>
      applyFallbackChain(cfgWithAgent(), "ghost", { primary: "openai/gpt-5", fallbacks: [] }),
    ).toThrow(NoxilFallbackError);
  });

  it("noxilAgentExists matches configured agents only", () => {
    const cfg = cfgWithAgent();
    expect(noxilAgentExists(cfg, "main")).toBe(true);
    expect(noxilAgentExists(cfg, "ghost")).toBe(false);
  });
});
