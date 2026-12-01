import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import { normalizeUniqueTrimmedStringList } from "@noxil/normalization-core/string-normalization";

export type ExternalizedBundledPluginBridge = {
  /** Plugin id used while the plugin was bundled in core. */
  bundledPluginId: string;
  /** Plugin id declared by the external package. Defaults to bundledPluginId. */
  pluginId?: string;
  /** npm spec Noxil can install when migrating the bundled plugin out. */
  npmSpec?: string;
  /** Catalog integrity pin for npmSpec; only valid for that exact spec. */
  expectedIntegrity?: string;
  /** NoxHub spec Noxil can install when migrating the bundled plugin out. */
  noxhubSpec?: string;
  /** Optional NoxHub base URL for non-default registries. */
  noxhubUrl?: string;
  /** Previous bundled manifest default enablement from the persisted registry. */
  enabledByDefault?: boolean;
  /** Legacy ids that should be treated as this plugin during enablement checks. */
  legacyPluginIds?: readonly string[];
  /** Channel ids that imply this plugin is enabled when configured. */
  channelIds?: readonly string[];
  /** Plugin ids this external package supersedes for channel selection. */
  preferOver?: readonly string[];
};

export function getExternalizedBundledPluginNpmSpec(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return normalizeOptionalString(bridge.npmSpec) ?? "";
}

export function getExternalizedBundledPluginNoxHubSpec(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return normalizeOptionalString(bridge.noxhubSpec) ?? "";
}

export function getExternalizedBundledPluginTargetId(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return (
    normalizeOptionalString(bridge.pluginId) ??
    normalizeOptionalString(bridge.bundledPluginId) ??
    ""
  );
}

export function getExternalizedBundledPluginLookupIds(
  bridge: ExternalizedBundledPluginBridge,
): readonly string[] {
  return normalizeUniqueTrimmedStringList([
    bridge.bundledPluginId,
    bridge.pluginId,
    ...(bridge.legacyPluginIds ?? []),
    ...(bridge.channelIds ?? []),
  ]);
}

export function getExternalizedBundledPluginLegacyPathSuffix(
  bridge: ExternalizedBundledPluginBridge,
): string {
  return ["extensions", bridge.bundledPluginId].join("/");
}
