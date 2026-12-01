import { expect, it } from "vitest";
import { registerNoxilAgentDatabase } from "../../state/noxil-agent-db-registry.js";
import { openNoxilAgentDatabase } from "../../state/noxil-agent-db.js";
import { resolveNoxilAgentSqlitePath } from "../../state/noxil-agent-db.paths.js";
import { withNoxilTestState } from "../../test-utils/noxil-test-state.js";
import { replaceSessionEntrySync } from "./session-accessor.sqlite-entry.js";
import { prepareLeaseFacts } from "./session-delivery-generation.js";

it.each([
  ...(["same", "unrelated"] as const).map((change) => ({
    change,
    location: "shared",
  })),
  ...(["same", "unrelated"] as const).map((change) => ({
    change,
    location: "canonical",
  })),
])(
  "retains only unchanged $location sharing sources after a $change registry publication",
  async ({ change, location }) => {
    await withNoxilTestState({ scenario: "minimal" }, async (state) => {
      const canonical = location === "canonical";
      const storePath = canonical
        ? resolveNoxilAgentSqlitePath({ agentId: "main", env: state.env })
        : state.statePath("shared.sqlite");
      const registration = { agentId: "main", path: storePath, env: state.env };
      openNoxilAgentDatabase(registration);
      const agentId = canonical ? "main" : "ops";
      const target = { agentId, sessionKey: `agent:${agentId}:registry-sharing` };
      replaceSessionEntrySync(
        { ...target, storePath },
        { sessionId: "registry-sharing", lifecycleRevision: "first", updatedAt: 1 },
      );
      const prepared = await prepareLeaseFacts({
        ...target,
        storePath,
        sessionId: "registry-sharing",
        lifecycleRevision: "first",
      });
      try {
        if (change === "unrelated") {
          openNoxilAgentDatabase({ agentId: "neighbor", env: state.env });
        } else {
          registerNoxilAgentDatabase(registration);
        }
        prepared.assertCurrent();
        expect(prepared.prepareRead()).toBeUndefined();
      } finally {
        prepared.release();
      }
    });
  },
);
