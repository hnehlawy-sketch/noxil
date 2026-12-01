import { expectDefined } from "@noxil/normalization-core";
import { expect, it, vi } from "vitest";
import type { NoxilConfig } from "../config/types.noxil.js";
import { createPluginToolAllowlist } from "../plugins/tool-grant-allowlist.js";
import "./test-helpers/fast-bash-tools.js";
import "./test-helpers/fast-coding-tools.js";
import "./test-helpers/fast-noxil-tools.js";
import { createNoxilCodingTools } from "./agent-tools.js";
import { prepareConversationCapabilityProfile } from "./conversation-capability-profile.js";
import { createNoxilTools } from "./noxil-tools.js";

it("materializes additive runtime tools while preserving normal deny policy", async () => {
  const createNoxilToolsMock = vi.mocked(createNoxilTools);
  createNoxilToolsMock.mockClear();
  const config: NoxilConfig = { tools: { profile: "coding", deny: ["workboard_block"] } };

  createNoxilCodingTools({
    config,
    conversationCapabilityProfile: await prepareConversationCapabilityProfile({
      config,
      runtimePluginToolGrant: {
        pluginId: "workboard",
        toolNames: ["workboard_heartbeat", "workboard_complete"],
      },
    }),
  });

  expect(createNoxilToolsMock).toHaveBeenCalledTimes(1);
  const options = expectDefined(createNoxilToolsMock.mock.lastCall?.[0], "tool options");
  expect(options.pluginToolAllowlist).not.toContain("workboard_heartbeat");
  expect(
    createPluginToolAllowlist(options.pluginToolAllowlist).allowsTool(
      "workboard",
      "workboard_heartbeat",
    ),
  ).toBe(true);
  // The grant stays encoded in the allowlist; tool construction learns only its owner.
  expect(options).not.toHaveProperty("runtimePluginToolGrant");
  expect(options).toHaveProperty("runtimePluginToolOwnerId", "workboard");
  expect(options.pluginToolDenylist).toContain("workboard_block");
});
