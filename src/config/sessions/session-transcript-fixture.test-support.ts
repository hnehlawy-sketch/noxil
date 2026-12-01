import { openNoxilAgentDatabase } from "../../state/noxil-agent-db.js";
import { withNoxilTestState } from "../../test-utils/noxil-test-state.js";
import type { NoxilTestState } from "../../test-utils/noxil-test-state.js";

export function transcriptScope(env: NodeJS.ProcessEnv, sessionId: string, storePath: string) {
  return { agentId: "main", env, sessionId, sessionKey: `agent:main:${sessionId}`, storePath };
}

export function withTranscriptDatabase<T>(
  sessionId: string,
  run: (fixture: {
    state: NoxilTestState;
    database: ReturnType<typeof openNoxilAgentDatabase>;
    scope: ReturnType<typeof transcriptScope>;
  }) => Promise<T>,
) {
  return withNoxilTestState({ scenario: "minimal" }, (state) => {
    const database = openNoxilAgentDatabase({ agentId: "main", env: state.env });
    return run({ state, database, scope: transcriptScope(state.env, sessionId, database.path) });
  });
}
