import { createAccountListHelpers, mergeAccountConfig } from "noxil/plugin-sdk/account-helpers";
import { normalizeAccountId } from "noxil/plugin-sdk/account-id";
import { resolveAccountKey } from "noxil/plugin-sdk/account-resolution";
import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { hasConfiguredSecretInput } from "noxil/plugin-sdk/secret-input";
import type { XAccountConfig } from "./config-schema.js";
import { resolveXCostLimits } from "./cost-limits.js";

const accounts = createAccountListHelpers<XAccountConfig>("x", {
  omitKeys: ["defaultAccount"],
  nestedObjectKeys: ["guests", "costLimits", "verifiedFromGitHub"],
  implicitDefaultAccount: { channelKeys: ["userId", "clientId", "refreshToken"] },
});
export const listXAccountIds = accounts.listAccountIds;
export const listXRuntimeAccountIds = (cfg: NoxilConfig) => [
  ...new Set(listXAccountIds(cfg).map(normalizeAccountId)),
];
export const resolveDefaultXAccountId = accounts.resolveDefaultAccountId;
/** Config keys keep their authored case; this finds the key `resolveXAccount` reads. */
export function resolveXAccountKey(cfg: NoxilConfig, accountId: string) {
  const id = normalizeAccountId(accountId);
  return resolveAccountKey(cfg.channels?.x?.accounts, id, undefined, undefined, { channelId: "x" });
}
export function resolveXAccount(cfg: NoxilConfig, requested?: string | null) {
  const accountId = normalizeAccountId(requested ?? resolveDefaultXAccountId(cfg));
  const config = accounts.resolveAccountConfig(cfg, accountId);
  if (config.guests) {
    config.guests = mergeAccountConfig({
      channelConfig: cfg.channels?.x?.guests,
      accountConfig: config.guests,
      nestedObjectKeys: ["tools"],
    });
  }
  const enabled = cfg.channels?.x?.enabled !== false && config.enabled !== false;
  const configured = Boolean(
    config.userId &&
    config.username &&
    config.clientId &&
    hasConfiguredSecretInput(config.clientSecret) &&
    hasConfiguredSecretInput(config.refreshToken),
  );
  return {
    accountId,
    config,
    costLimits: resolveXCostLimits(config.costLimits),
    enabled,
    configured,
    userId: config.userId ?? "",
    username: config.username ?? "",
    name: config.name,
  };
}
export type ResolvedXAccount = ReturnType<typeof resolveXAccount>;
