import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { inspectDiscordAccount } from "./src/account-inspect.js";

export function inspectDiscordReadOnlyAccount(cfg: NoxilConfig, accountId?: string | null) {
  return inspectDiscordAccount({ cfg, accountId });
}
