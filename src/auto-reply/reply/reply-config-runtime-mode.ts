import type { NoxilConfig } from "../../config/types.noxil.js";

// Reply completeness is process-local metadata. Keep it off config objects so
// frozen runtime snapshots and identity-keyed caches remain valid.
const replyConfigRuntimeModes = new WeakMap<NoxilConfig, "fast" | "full">();

export function markReplyConfigRuntimeMode<T extends NoxilConfig>(
  config: T,
  runtimeMode: "fast" | "full",
): T {
  replyConfigRuntimeModes.set(config, runtimeMode);
  return config;
}

export function isCompleteReplyConfig(config: unknown): config is NoxilConfig {
  return Boolean(
    config && typeof config === "object" && replyConfigRuntimeModes.has(config as NoxilConfig),
  );
}

export function usesFullReplyRuntime(config: unknown): boolean {
  if (!config || typeof config !== "object") {
    return false;
  }
  const mode = replyConfigRuntimeModes.get(config as NoxilConfig);
  return mode === "full";
}
