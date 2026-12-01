import type { NoxilConfig } from "./runtime-api.js";
import { inspectTelegramAccount } from "./src/account-inspect.js";

export function inspectTelegramReadOnlyAccount(cfg: NoxilConfig, accountId?: string | null) {
  return inspectTelegramAccount({ cfg, accountId });
}
