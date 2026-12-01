import type { PluginManifestRegistry } from "../plugins/manifest-registry.js";
import { createPluginManifestRecordFixture } from "../plugins/plugin-metadata.test-support.js";
import { createPathResolutionEnv, withEnvAsync } from "../test-utils/env.js";

export function createConfigWriteHomeFixture(makeHome: (prefix: string) => Promise<string>) {
  return async <T>(fn: (home: string) => Promise<T>): Promise<T> => {
    const home = await makeHome("case");
    return withEnvAsync(
      createPathResolutionEnv(home, {
        // Env-only state readers and global write metadata must share the injected IO home.
        NOXIL_CONFIG_PATH: undefined,
        NOXIL_DEFER_SHELL_ENV_FALLBACK: undefined,
        NOXIL_LOAD_SHELL_ENV: undefined,
        NOXIL_SHELL_ENV_TIMEOUT_MS: undefined,
      }),
      () => fn(home),
    );
  };
}

export function createConfigWritePluginRegistry(
  id: string,
  configSchema: NonNullable<PluginManifestRegistry["plugins"][number]["configSchema"]>,
  enabledByDefault?: boolean,
): PluginManifestRegistry {
  const rootDir = `/tmp/noxil-test-${id}`;
  return {
    diagnostics: [],
    plugins: [
      createPluginManifestRecordFixture({
        id,
        rootDir,
        source: `${rootDir}/index.ts`,
        manifestPath: `${rootDir}/noxil.plugin.json`,
        configSchema,
        ...(enabledByDefault === undefined ? {} : { enabledByDefault }),
      }),
    ],
  };
}

export const defaultedDemoPluginRegistry = createConfigWritePluginRegistry(
  "demo",
  {
    type: "object",
    properties: { mode: { type: "string", default: "auto" } },
    additionalProperties: true,
  },
  true,
);
