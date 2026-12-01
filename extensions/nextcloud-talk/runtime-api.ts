// Private runtime barrel for the bundled Nextcloud Talk extension.
// Keep this barrel thin and aligned with the local extension surface.

export type { AllowlistMatch } from "noxil/plugin-sdk/allow-from";
export type { ChannelGroupContext } from "noxil/plugin-sdk/channel-contract";
export { logInboundDrop } from "noxil/plugin-sdk/channel-inbound";
export { createChannelPairingController } from "noxil/plugin-sdk/channel-pairing";
export type {
  GroupPolicy,
  GroupToolPolicyConfig,
  NoxilConfig,
} from "noxil/plugin-sdk/config-contracts";
export {
  GROUP_POLICY_BLOCKED_LABEL,
  resolveAllowlistProviderRuntimeGroupPolicy,
  resolveDefaultGroupPolicy,
  warnMissingProviderGroupPolicyFallbackOnce,
} from "noxil/plugin-sdk/runtime-group-policy";
export type { OutboundReplyPayload } from "noxil/plugin-sdk/reply-payload";
export type { PluginRuntime } from "noxil/plugin-sdk/runtime-store";
export type { RuntimeEnv } from "noxil/plugin-sdk/runtime";
export { fetchWithSsrFGuard } from "noxil/plugin-sdk/ssrf-runtime";
export { setNextcloudTalkRuntime } from "./src/runtime.js";
