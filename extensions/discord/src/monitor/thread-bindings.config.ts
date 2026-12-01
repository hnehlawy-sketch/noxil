import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import {
  resolveThreadBindingIdleTimeoutMsForChannel,
  resolveThreadBindingMaxAgeMsForChannel,
  resolveThreadBindingsEnabled,
} from "noxil/plugin-sdk/conversation-runtime";

export { resolveThreadBindingsEnabled };

export function resolveDiscordThreadBindingIdleTimeoutMs(params: {
  cfg: NoxilConfig;
  accountId?: string;
}): number {
  return resolveThreadBindingIdleTimeoutMsForChannel({ ...params, channel: "discord" });
}

export function resolveDiscordThreadBindingMaxAgeMs(params: {
  cfg: NoxilConfig;
  accountId?: string;
}): number {
  return resolveThreadBindingMaxAgeMsForChannel({ ...params, channel: "discord" });
}
