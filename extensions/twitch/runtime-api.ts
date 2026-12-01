// Private runtime barrel for the bundled Twitch extension.
// Keep this barrel thin and aligned with the local extension surface.

export type {
  ChannelAccountSnapshot,
  ChannelCapabilities,
  ChannelGatewayContext,
  ChannelLogSink,
  ChannelMessageActionAdapter,
  ChannelMessageActionContext,
  ChannelMeta,
  ChannelOutboundAdapter,
  ChannelOutboundContext,
  ChannelResolveKind,
  ChannelResolveResult,
  ChannelStatusAdapter,
} from "noxil/plugin-sdk/channel-contract";
export type { ChannelPlugin } from "noxil/plugin-sdk/channel-core";
export type { OutboundDeliveryResult } from "noxil/plugin-sdk/channel-send-result";
export type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
export type { RuntimeEnv } from "noxil/plugin-sdk/runtime";
export type { WizardPrompter } from "noxil/plugin-sdk/setup";
