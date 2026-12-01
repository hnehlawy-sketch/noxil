// Private runtime barrel for the bundled Microsoft Teams extension.
// Keep this barrel thin and aligned with the local extension surface.

export { DEFAULT_ACCOUNT_ID } from "noxil/plugin-sdk/account-id";
export { mergeAllowlist, summarizeMapping } from "noxil/plugin-sdk/allow-from";
export type {
  BaseProbeResult,
  ChannelDirectoryEntry,
  ChannelGroupContext,
  ChannelMessageActionName,
  ChannelOutboundAdapter,
} from "noxil/plugin-sdk/channel-contract";
export type { ChannelPlugin } from "noxil/plugin-sdk/channel-core";
export { logTypingFailure } from "noxil/plugin-sdk/channel-outbound";
export { createChannelPairingController } from "noxil/plugin-sdk/channel-pairing";
export { createChannelMessageReplyPipeline } from "noxil/plugin-sdk/channel-outbound";
export {
  PAIRING_APPROVED_MESSAGE,
  buildProbeChannelStatusSummary,
  createDefaultChannelRuntimeState,
} from "noxil/plugin-sdk/channel-status";
export {
  buildChannelKeyCandidates,
  normalizeChannelSlug,
  resolveChannelEntryMatchWithFallback,
  resolveNestedAllowlistDecision,
} from "noxil/plugin-sdk/channel-targets";
export type {
  GroupToolPolicyConfig,
  MSTeamsChannelConfig,
  MSTeamsCloudName,
  MSTeamsConfig,
  MSTeamsReplyStyle,
  MSTeamsTeamConfig,
  MarkdownTableMode,
  NoxilConfig,
} from "noxil/plugin-sdk/config-contracts";
export { isDangerousNameMatchingEnabled } from "noxil/plugin-sdk/dangerous-name-runtime";
export { resolveDefaultGroupPolicy } from "noxil/plugin-sdk/runtime-group-policy";
export {
  detectMime,
  extensionForMime,
  extractOriginalFilename,
  getFileExtension,
} from "noxil/plugin-sdk/media-runtime";
export { resolveChannelMediaMaxBytes } from "noxil/plugin-sdk/account-helpers";
export { loadOutboundMediaFromUrl } from "noxil/plugin-sdk/outbound-media";
// Deprecated media-legacy-projection surface; the re-export stays until the
// compat record's removeAfter window expires (deleted in retirement PR 4).
export { buildMediaPayload } from "noxil/plugin-sdk/reply-payload";
export type { ReplyPayload } from "noxil/plugin-sdk/reply-payload";
export type { PluginRuntime } from "noxil/plugin-sdk/runtime-store";
export type { RuntimeEnv } from "noxil/plugin-sdk/runtime";
export type { SsrFPolicy } from "noxil/plugin-sdk/ssrf-runtime";
export { fetchWithSsrFGuard } from "noxil/plugin-sdk/ssrf-runtime";
export { normalizeStringEntries } from "noxil/plugin-sdk/string-normalization-runtime";
export { chunkTextForOutbound } from "noxil/plugin-sdk/text-chunking";
export { DEFAULT_WEBHOOK_MAX_BODY_BYTES } from "noxil/plugin-sdk/webhook-ingress";
export { setMSTeamsRuntime } from "./src/runtime.js";
