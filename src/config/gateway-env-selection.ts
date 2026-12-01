import { collectConfigRuntimeEnvVars } from "./env-vars.js";
import type { NoxilConfig } from "./types.js";

export const GATEWAY_CONFIG_SELECTION_ENV_KEYS: ReadonlySet<string> = new Set([
  "ANDROID_DATA",
  "HOME",
  "HOMEDRIVE",
  "HOMEPATH",
  "NOXIL_AGENT_DIR",
  "NOXIL_CONFIG_PATH",
  "NOXIL_HOME",
  "NOXIL_INCLUDE_ROOTS",
  "NOXIL_CONFIG_READONLY",
  "NOXIL_NIX_MODE",
  "NOXIL_OAUTH_DIR",
  "NOXIL_PACKAGE_DIR",
  "NOXIL_PROFILE",
  "NOXIL_STATE_DIR",
  "NOXIL_WORKSPACE_DIR",
  "PI_CODING_AGENT_DIR",
  "PREFIX",
  "USERPROFILE",
]);

/** Rejects config.env changes that would retarget a running Gateway process. */
export function assertGatewayConfigEnvSelectionUnchanged(
  previousConfig: NoxilConfig,
  nextConfig: NoxilConfig,
): void {
  const normalize = (config: NoxilConfig) =>
    new Map(
      Object.entries(collectConfigRuntimeEnvVars(config)).map(([key, value]) => [
        key.toUpperCase(),
        value,
      ]),
    );
  const previous = normalize(previousConfig);
  const next = normalize(nextConfig);
  for (const key of GATEWAY_CONFIG_SELECTION_ENV_KEYS) {
    if (previous.get(key) !== next.get(key)) {
      throw new Error(
        `Config env cannot change process-stable Gateway selector ${key} during reload. Restart with the target environment instead.`,
      );
    }
  }
}
