import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { inspectSlackAccount } from "./src/account-inspect.js";

export function inspectSlackReadOnlyAccount(cfg: NoxilConfig, accountId?: string | null) {
  return inspectSlackAccount({ cfg, accountId });
}
