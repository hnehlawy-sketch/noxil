/** Canonical opt-in for Noxil ID runtime and presentation boundaries. */
export function isNoxilIdEnabled(config: { enabled?: boolean } | undefined): boolean {
  return config?.enabled === true;
}

/** Feature-owned plugin surfaces are absent until their owning feature is enabled. */
export function isNoxilIdPluginVisible(
  pluginId: string,
  config: { gateway?: { noxilId?: { enabled?: boolean } } } | null | undefined,
): boolean {
  return pluginId !== "noxil-id-access" || isNoxilIdEnabled(config?.gateway?.noxilId);
}

/** A list filter that drops feature-owned plugins while their feature is off. */
export function idFeatureVisible(
  config: Parameters<typeof isNoxilIdPluginVisible>[1],
): (plugin: { id: string }) => boolean {
  return (plugin) => isNoxilIdPluginVisible(plugin.id, config);
}
