import type { NoxilConfig } from "../../../../src/config/types.noxil.js";

export function withFixturePlugin(
  config: NoxilConfig,
  pluginDir: string,
  pluginId: string,
): NoxilConfig {
  return {
    ...config,
    plugins: {
      ...config.plugins,
      enabled: true,
      allow: [...new Set([...(config.plugins?.allow ?? []), pluginId])],
      load: {
        ...config.plugins?.load,
        paths: [...new Set([...(config.plugins?.load?.paths ?? []), pluginDir])],
      },
      entries: {
        ...config.plugins?.entries,
        [pluginId]: { enabled: true },
      },
    },
  };
}
