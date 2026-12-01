// Covers agent directory resolution across config and environment overrides.
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findDuplicateAgentDirs } from "./agent-dirs.js";
import type { NoxilConfig } from "./types.js";

describe("findDuplicateAgentDirs", () => {
  it("finds duplicate explicit dirs in keyed agent entries", () => {
    const cfg: NoxilConfig = {
      agents: {
        ownership: "explicit",
        entries: {
          alpha: { agentDir: "/srv/shared-agent" },
          beta: { agentDir: "/srv/shared-agent" },
        },
      },
    };

    expect(findDuplicateAgentDirs(cfg)).toEqual([
      { agentDir: "/srv/shared-agent", agentIds: ["alpha", "beta"] },
    ]);
  });

  it.each([
    {
      name: "NOXIL_HOME",
      env: { NOXIL_HOME: "/srv/noxil-home", HOME: "/home/other" },
      stateDir: "/srv/noxil-home/.noxil",
    },
    {
      name: "NOXIL_STATE_DIR",
      env: { NOXIL_STATE_DIR: "/srv/noxil-state", NOXIL_HOME: "/home/other" },
      stateDir: "/srv/noxil-state",
    },
    {
      name: "the supplied home resolver",
      env: {},
      stateDir: "/srv/fallback-home/.noxil",
    },
  ])("detects a configured directory colliding with $name", ({ env, stateDir }) => {
    const agentDir = path.resolve(stateDir, "agents", "alpha", "agent");
    const cfg: NoxilConfig = {
      agents: { entries: { alpha: {}, beta: { agentDir } } },
    };

    expect(findDuplicateAgentDirs(cfg, { env, homedir: () => "/srv/fallback-home" })).toEqual([
      { agentDir, agentIds: ["alpha", "beta"] },
    ]);
  });
});
