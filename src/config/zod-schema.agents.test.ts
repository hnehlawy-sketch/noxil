import { describe, expect, it } from "vitest";
import { AgentsSchema } from "./zod-schema.agents.js";
import { NoxilSchema } from "./zod-schema.js";

describe("agent recommended prompts", () => {
  it("shares plugin whitespace and Unicode limits", () => {
    const recommendedPrompts = ["  Brief\n me  ", "🌙".repeat(128)];
    expect(AgentsSchema.parse({ entries: { briefing: { recommendedPrompts } } })).toMatchObject({
      entries: { briefing: { recommendedPrompts: ["Brief me", "🌙".repeat(128)] } },
    });
  });
  it.each([undefined, [], ["Brief me", "Set up a repository"]])(
    "accepts optional starters %j",
    (recommendedPrompts) => {
      const result = AgentsSchema.safeParse({
        entries: { briefing: { description: "Follows repositories.", recommendedPrompts } },
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toMatchObject({ entries: { briefing: { recommendedPrompts } } });
      }
    },
  );
  it.each(["Brief me", [""], ["   "], [12], ["a", "b", "c", "d"], ["x".repeat(129)]])(
    "rejects invalid starters %j",
    (recommendedPrompts) => {
      expect(
        AgentsSchema.safeParse({ entries: { briefing: { recommendedPrompts } } }).success,
      ).toBe(false);
    },
  );
});

describe("workspace file modes", () => {
  it.each(["0600", "0620", "0640", "0660"])("accepts %s at either scope", (mode) => {
    expect(
      AgentsSchema.safeParse({
        defaults: { workspaceFileMode: mode },
        entries: { main: { workspaceFileMode: mode } },
      }).success,
    ).toBe(true);
  });

  it.each(["600", "0400", "0644", "0700", "1660", "0666", 0o660])(
    "rejects unsafe or non-octal-string mode %j with a useful error",
    (mode) => {
      for (const config of [
        { defaults: { workspaceFileMode: mode }, entries: { main: {} } },
        { entries: { main: { workspaceFileMode: mode } } },
      ]) {
        const result = AgentsSchema.safeParse(config);
        expect(result.success).toBe(false);
        if (!result.success) {
          expect(result.error.issues[0]?.message).toContain("0600, 0620, 0640, or 0660");
        }
      }
    },
  );
});

describe("delegated persistent change approval", () => {
  it.each([true, false, undefined])(
    "preserves %s at global and agent scope",
    (autoApproveChanges) => {
      const noxil = autoApproveChanges === undefined ? {} : { autoApproveChanges };
      const config = {
        tools: { noxil },
        agents: { entries: { main: { tools: { noxil } } } },
      };
      const result = NoxilSchema.safeParse(config);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tools?.noxil).toEqual(noxil);
        expect(result.data.agents?.entries?.main?.tools?.noxil).toEqual(noxil);
      }
    },
  );

  it.each(["true", 1, null])("rejects non-boolean authorization %j", (autoApproveChanges) => {
    const tools = { noxil: { autoApproveChanges } };
    expect(NoxilSchema.safeParse({ tools }).success).toBe(false);
    expect(AgentsSchema.safeParse({ entries: { main: { tools } } }).success).toBe(false);
  });
});

describe("agent roster ownership", () => {
  it("rejects an empty roster after load-time migration", () => {
    expect(AgentsSchema.safeParse({ entries: {} }).success).toBe(false);
  });

  it("rejects a markerless multi-agent roster without explicit ownership", () => {
    const result = AgentsSchema.safeParse({ entries: { alpha: {}, beta: {} } });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain('agents.ownership="explicit"');
      expect(result.error.issues[0]?.message).toContain("run noxil doctor");
    }
  });

  it("rejects multiple legacy default markers", () => {
    expect(
      AgentsSchema.safeParse({
        entries: { alpha: { default: true }, beta: { default: true } },
      }).success,
    ).toBe(false);
  });

  it("rejects entry keys that resolve to the same agent id", () => {
    const result = AgentsSchema.safeParse({
      ownership: "explicit",
      entries: { Ops: {}, ops: {} },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["entries", "ops"],
        message:
          'agents.entries keys "Ops" and "ops" resolve to the same agent id "ops"; rename one key so each agent has a unique id',
      });
    }
  });

  it("rejects a legacy marker with explicit ownership", () => {
    expect(
      AgentsSchema.safeParse({
        ownership: "explicit",
        entries: { alpha: { default: true }, beta: {} },
      }).success,
    ).toBe(false);
  });
});

describe("explicit ambient agent targets", () => {
  it("rejects an unknown explicit target", () => {
    const result = NoxilSchema.safeParse({
      agents: { defaults: { systemAgent: { agentId: "missing" } }, entries: { main: {} } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toContain("Unknown agent id");
    }
  });

  it("accepts configured system-agent, compatibility, and Talk targets", () => {
    expect(
      NoxilSchema.safeParse({
        agents: {
          defaults: {
            systemAgent: { agentId: "ops" },
            authInheritance: { agentId: "ops" },
            sessionStore: { agentId: "ops" },
          },
          entries: { ops: {} },
        },
        talk: { agentId: "ops" },
      }).success,
    ).toBe(true);
  });
});

describe("agent GitHub sandbox identity", () => {
  const profileId = "ghp_0123456789abcdef0123456789abcdef";

  it("accepts an explicit sandbox identity opt-in for one agent", () => {
    const github = { profileId, allowInSandbox: true };
    const result = AgentsSchema.safeParse({ entries: { release: { tools: { github } } } });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data?.entries?.release?.tools?.github).toEqual(github);
    }
  });

  it("rejects a non-boolean sandbox identity opt-in", () => {
    const result = AgentsSchema.safeParse({
      entries: { release: { tools: { github: { profileId, allowInSandbox: "true" } } } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({
          path: ["entries", "release", "tools", "github", "allowInSandbox"],
        }),
      ]);
    }
  });

  it("rejects a global sandbox identity opt-in", () => {
    const result = NoxilSchema.safeParse({
      tools: { github: { profileId, allowInSandbox: true } },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toEqual([
        expect.objectContaining({ path: ["tools", "github"], code: "unrecognized_keys" }),
      ]);
    }
  });
});
