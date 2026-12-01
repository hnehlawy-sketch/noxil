import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { expandAllowFromWithAccessGroups } from "noxil/plugin-sdk/security-runtime";
import { mergeTelegramAccountConfig } from "../accounts.js";
import { isNumericTelegramSenderUserId, normalizeTelegramAllowFromEntry } from "../allow-from.js";

export async function isTelegramMiniAppOwner(params: {
  cfg: NoxilConfig;
  accountId: string;
  userId: string;
}): Promise<boolean> {
  const userId = params.userId.trim();
  if (!isNumericTelegramSenderUserId(userId)) {
    return false;
  }
  const account = mergeTelegramAccountConfig(params.cfg, params.accountId);
  const allowFrom = [...(account.allowFrom ?? []), ...(params.cfg.commands?.ownerAllowFrom ?? [])];
  // Dashboard access is stricter than core senderIsOwner: wildcard and username
  // allowFrom entries never grant the numeric-id match that mints an operator credential.
  const expanded = await expandAllowFromWithAccessGroups({
    cfg: params.cfg,
    channel: "telegram",
    accountId: params.accountId,
    allowFrom,
    senderId: userId,
    isSenderAllowed: (senderId, entries) =>
      entries.some((entry) => normalizeTelegramAllowFromEntry(entry) === senderId),
  });
  return expanded.some((entry) => normalizeTelegramAllowFromEntry(entry) === userId);
}
