import type { GatewayReloadMode } from "../config/types.gateway.js";
import type { NoxilConfig } from "../config/types.noxil.js";

export function resolveGatewayReloadSettings(
  cfg: NoxilConfig,
  debounceMs = 300,
): { mode: GatewayReloadMode; debounceMs: number } {
  return { mode: cfg.gateway?.reload?.mode === "off" ? "off" : "hybrid", debounceMs };
}
