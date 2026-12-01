import type { NoxilPluginServiceContext } from "noxil/plugin-sdk/plugin-entry";
import type { McpEventsConfig } from "./config.js";
import type { McpEventsRuntime } from "./state.js";

type ServiceCron = NonNullable<ReturnType<NonNullable<NoxilPluginServiceContext["getCron"]>>>;
export type EventSourceSnapshot = Awaited<
  ReturnType<NonNullable<ServiceCron["readEventSources"]>>
>[number];
export type EventCron = Required<Pick<ServiceCron, "readEventSources" | "runEvent">>;
export type McpEventsDependencies = {
  runtime: McpEventsRuntime;
  config: McpEventsConfig;
  scheduler: Pick<
    NonNullable<NoxilPluginServiceContext["scheduler"]>,
    "signal" | "now" | "schedule" | "beginClose"
  >;
  cron: EventCron;
  prepareSource: NonNullable<NoxilPluginServiceContext["mcpEvents"]>["prepareSource"];
  logger: NoxilPluginServiceContext["logger"];
};
