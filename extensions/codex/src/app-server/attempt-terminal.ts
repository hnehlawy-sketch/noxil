import type { AgentHarnessAttemptResult } from "noxil/plugin-sdk/agent-harness-runtime";
import type { TranscriptEntryAnchor } from "noxil/plugin-sdk/session-transcript-runtime";

export type EmbeddedRunAttemptResult = Extract<AgentHarnessAttemptResult, { terminal: unknown }> & {
  /** Host-private terminal identity returned to the harness selection boundary. */
  contextEngineTerminalAnchor?: TranscriptEntryAnchor;
};
export type AttemptFailureSource = Extract<
  EmbeddedRunAttemptResult["terminal"],
  { kind: "failed" }
>["source"];
export type AttemptSettlementWarning = NonNullable<
  Extract<EmbeddedRunAttemptResult["terminal"], { kind: "ok" }>["settlementWarning"]
>;
export { agentHarnessAttemptTerminal as attemptTerminal } from "noxil/plugin-sdk/agent-harness-runtime";
