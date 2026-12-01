// Keep this barrel thin and generic-only.

export type {
  ChannelGroupContext,
  ChannelMessageActionName,
  ChannelMeta,
  ChannelOutboundAdapter,
  ChannelPlugin,
  HistoryEntry,
  NoxilConfig,
  NoxilPluginApi,
  OutboundIdentity,
  PluginRuntime,
  ReplyPayload,
} from "noxil/plugin-sdk/core";
export type { NoxilConfig as NoxilConfig } from "noxil/plugin-sdk/core";
export type RuntimeEnv = {
  log: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
  exit: (code: number) => void;
};
export {
  evaluateSupplementalContextVisibility,
  resolveChannelContextVisibilityMode,
} from "noxil/plugin-sdk/context-visibility-runtime";
export { normalizeAgentId } from "noxil/plugin-sdk/routing";
export { setFeishuRuntime } from "./src/runtime.js";
