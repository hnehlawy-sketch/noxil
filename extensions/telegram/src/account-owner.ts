import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { resolveAgentRoute } from "noxil/plugin-sdk/routing";

export function resolveTelegramAccountOwnerAgentId(params: {
  cfg: NoxilConfig;
  accountId?: string | null;
}): string {
  const { cfg, accountId } = params;
  return resolveAgentRoute({ cfg, channel: "telegram", accountId }).agentId;
}
