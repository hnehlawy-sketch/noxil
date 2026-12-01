import "../test-utils/prepare-compiled-subprocesses.js";
import { expectDefined } from "@noxil/normalization-core/expect";
import { expect, it } from "vitest";
import { readSessionEventTargetCommandOwner } from "../auto-reply/reply/session-event-target.js";
import { setRuntimeConfigSnapshot } from "../config/runtime-snapshot.js";
import { writeSessionEntry } from "../config/sessions/session-accessor.sqlite-entry-store.js";
import { openNoxilAgentDatabase } from "../state/noxil-agent-db.js";
import { openNoxilStateDatabase } from "../state/noxil-state-db.js";
import { withNoxilTestState } from "../test-utils/noxil-test-state.js";
import { createProcessSessionFixture } from "./bash-process-registry.test-helpers.js";
import { prepareExecExitNotification } from "./bash-tools.exec-notify.js";
import { withGatewayToolCallerIdentity } from "./tools/gateway-caller-context.js";

it.each([
  ["456", true],
  ["789", false],
] as const)(
  "retains requester %s's owner authority for its completion: %s",
  async (senderId, owner) => {
    await withNoxilTestState({ label: "exec-live-owner" }, async (state) => {
      const sessionKey = "agent:main:exec-owner";
      setRuntimeConfigSnapshot({
        agents: { entries: { main: {} } },
        channels: { telegram: {} },
        commands: { ownerAllowFrom: ["456"] },
      });
      openNoxilStateDatabase({ env: state.env });
      const database = openNoxilAgentDatabase({ agentId: "main", env: state.env });
      writeSessionEntry(database, sessionKey, {
        sessionId: "exec-owner",
        updatedAt: Date.now(),
        permissionMode: "full",
      });
      const process = createProcessSessionFixture({ id: "exec-owner", backgrounded: true });
      Object.assign(process, {
        agentId: "main",
        sessionKey,
        notifyOnExit: true,
        notifyOnExitEmptySuccess: true,
        exitCode: 0,
      });
      await withGatewayToolCallerIdentity(
        {
          agentId: "main",
          sessionKey,
          requesterOrigin: { sessionKey, messageProvider: "telegram", senderId },
        },
        () => prepareExecExitNotification(process, false, false),
      );
      const target = expectDefined(process.notifySessionTarget, "exec completion destination");
      expect(readSessionEventTargetCommandOwner(target)?.requester.senderId).toBe(
        owner ? senderId : undefined,
      );
    });
  },
);
