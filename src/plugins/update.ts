/** Updates installed plugins across npm, NoxHub, marketplace, Git, and bundled bridge sources. */
export type { PluginUpdateIntegrityDriftParams, PluginUpdateOutcome } from "./update-source.js";

export {
  createOperatorManagedPluginUpdateOutcome,
  isPluginInstallRecordUpdateSource,
  pluginInstallRecordMayMigrateConfigId,
} from "./update-source.js";
export { isNoxHubTrustSkippedOutcome } from "./update-attempt.js";
export { updateNpmInstalledPlugins } from "./update-installed.js";
export { syncPluginsForUpdateChannel } from "./update-channel.js";
