import type { NoxilConfig } from "../../config/types.js";
import {
  normalizePluginsConfig,
  resolveEffectivePluginActivationState,
} from "../../plugins/config-state.js";
import { isNoxilIdEnabled } from "../../shared/noxil-id-policy.js";

const ACCESS_PLUGIN_ID = "noxil-id-access";

/** Use the loader's policy precedence, including global disable and normalized ids. */
export function noxilIdAccessBlockReason(config: NoxilConfig): string | undefined {
  if (!isNoxilIdEnabled(config.gateway?.noxilId)) {
    return undefined;
  }
  const state = resolveEffectivePluginActivationState({
    id: ACCESS_PLUGIN_ID,
    origin: "bundled",
    config: normalizePluginsConfig(config.plugins),
    rootConfig: config,
    enabledByDefault: true,
  });
  return state.enabled ? undefined : state.reason;
}

export function noxilIdAccessWarning(config: NoxilConfig): string | undefined {
  const reason = noxilIdAccessBlockReason(config);
  if (!reason) {
    return undefined;
  }
  const explanation =
    reason === "not in allowlist"
      ? "plugins.allow does not include noxil-id-access. Run noxil doctor to add it with your consent."
      : reason === "blocked by denylist"
        ? "plugins.deny includes noxil-id-access. Remove that deny entry yourself if you want the page."
        : reason === "disabled in config"
          ? 'plugins.entries["noxil-id-access"].enabled is false. Change that setting yourself if you want the page.'
          : reason === "plugins disabled"
            ? "plugins.enabled is false. Enable plugins yourself if you want the page."
            : `${reason}. Review your plugin policy if you want the page.`;
  return `Noxil ID is on, but the Access page stays off: ${explanation}`;
}

/** Explicit activation or consented Doctor repair admits only the bundled Access plugin. */
export function withNoxilIdAccessAllowed(config: NoxilConfig): NoxilConfig {
  if (noxilIdAccessBlockReason(config) !== "not in allowlist") {
    return config;
  }
  return {
    ...config,
    plugins: { ...config.plugins, allow: [...(config.plugins?.allow ?? []), ACCESS_PLUGIN_ID] },
  };
}
