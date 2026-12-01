import type { SessionRow } from "@noxil/gateway-protocol";

export type { AgentsListResult } from "@noxil/gateway-protocol";
export type GatewaySessionRow = SessionRow & {
  hasActiveRun?: boolean;
  abortedLastRun?: boolean;
};
