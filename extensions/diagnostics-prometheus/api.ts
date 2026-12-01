export type {
  DiagnosticEventMetadata,
  DiagnosticEventPayload,
} from "noxil/plugin-sdk/diagnostic-runtime";
export { isInternalDiagnosticEventMetadata } from "noxil/plugin-sdk/diagnostic-runtime";
export {
  emptyPluginConfigSchema,
  type NoxilPluginApi,
  type NoxilPluginHttpRouteHandler,
  type NoxilPluginService,
  type NoxilPluginServiceContext,
} from "noxil/plugin-sdk/plugin-entry";
export { redactSensitiveText } from "noxil/plugin-sdk/security-runtime";

type PluginMetricsListener = Parameters<
  NonNullable<
    NonNullable<
      import("noxil/plugin-sdk/plugin-entry").NoxilPluginServiceContext["internalDiagnostics"]
    >["onPluginMetrics"]
  >
>[0];
/** Host-admitted plugin metric family delivered through `internalDiagnostics.onPluginMetrics`. */
export type PluginMetricFamily = Parameters<PluginMetricsListener["record"]>[0];
