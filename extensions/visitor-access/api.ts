import type { NoxilPluginApi } from "noxil/plugin-sdk/plugin-entry";

export {
  buildPluginConfigSchema,
  definePluginEntry,
  type AnyAgentTool,
  type NoxilPluginApi,
  type NoxilPluginToolContext,
  type PluginLogger,
} from "noxil/plugin-sdk/plugin-entry";
export type { PluginStateKeyedStore } from "noxil/plugin-sdk/plugin-state-runtime";
export { createPluginRuntimeStore, type PluginRuntime } from "noxil/plugin-sdk/runtime-store";

export type PluginGatewayAccessAuthority = NonNullable<
  ReturnType<Parameters<NoxilPluginApi["registerGatewayAccessPolicy"]>[0]["authorize"]>
>;
