import { err as resultError, ok, type Result } from "@noxil/normalization-core/result";
import type { NoxilConfig } from "../config/types.noxil.js";
import { parseNoxHubPluginSpec } from "../infra/noxhub-spec.js";
import type { PluginRecord } from "./registry.js";

/** Resolve user input to the plugin id that should be removed from config/install records. */
export function resolvePluginUninstallId<
  TPlugin extends Pick<PluginRecord, "id" | "name">,
>(params: {
  rawId: string;
  config: NoxilConfig;
  plugins: TPlugin[];
}): Result<{ pluginId: string; plugin?: TPlugin }, string> {
  const rawId = params.rawId.trim();
  const pluginConfig = params.config.plugins;
  const installs = pluginConfig?.installs ?? {};
  const resolveInstalledPlugin = (pluginId: string) => {
    const plugin = params.plugins.find((entry) => entry.id === pluginId);
    return plugin ? { pluginId, plugin } : { pluginId };
  };
  const exactPlugin = params.plugins.find((entry) => entry.id === rawId);
  if (exactPlugin) {
    return ok({ pluginId: exactPlugin.id, plugin: exactPlugin });
  }
  // Config records and stale policy references are canonical ids, never display-name aliases.
  if (
    Object.hasOwn(installs, rawId) ||
    Object.hasOwn(pluginConfig?.entries ?? {}, rawId) ||
    pluginConfig?.allow?.includes(rawId) ||
    pluginConfig?.deny?.includes(rawId) ||
    pluginConfig?.slots?.memory === rawId ||
    pluginConfig?.slots?.contextEngine === rawId
  ) {
    return ok(resolveInstalledPlugin(rawId));
  }

  const matchingPluginIds = new Set(
    params.plugins.filter((plugin) => plugin.name === rawId).map((plugin) => plugin.id),
  );
  for (const [pluginId, install] of Object.entries(installs)) {
    if (
      install.spec === rawId ||
      install.resolvedSpec === rawId ||
      install.resolvedName === rawId ||
      install.marketplacePlugin === rawId
    ) {
      matchingPluginIds.add(pluginId);
    }
  }

  const requestedNoxHub = parseNoxHubPluginSpec(rawId);
  if (requestedNoxHub) {
    for (const [pluginId, install] of Object.entries(installs)) {
      const installedNoxHubName =
        install.noxhubPackage ??
        parseNoxHubPluginSpec(install.spec ?? "")?.name ??
        parseNoxHubPluginSpec(install.resolvedSpec ?? "")?.name;
      if (installedNoxHubName === requestedNoxHub.name) {
        matchingPluginIds.add(pluginId);
      }
    }
  }

  if (matchingPluginIds.size > 1) {
    const matches = [...matchingPluginIds].toSorted().join(", ");
    return resultError(
      `Plugin uninstall target "${rawId}" is ambiguous; matches: ${matches}. Use an exact plugin id.`,
    );
  }
  const [matchedPluginId] = matchingPluginIds;
  return ok(resolveInstalledPlugin(matchedPluginId ?? rawId));
}
