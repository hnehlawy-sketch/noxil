import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import {
  resolveReactionLevel,
  type ReactionLevel,
  type ResolvedReactionLevel as BaseResolvedReactionLevel,
} from "noxil/plugin-sdk/status-helpers";
import { inspectTelegramAccount } from "./account-inspect.js";

export type TelegramReactionLevel = ReactionLevel;
export type ResolvedReactionLevel = BaseResolvedReactionLevel;

export function resolveTelegramReactionLevel(params: {
  cfg: NoxilConfig;
  accountId?: string;
}): ResolvedReactionLevel {
  return resolveReactionLevel({
    value: inspectTelegramAccount(params).config.reactionLevel,
    defaultLevel: "minimal",
    invalidFallback: "ack",
  });
}
