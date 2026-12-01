import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import { resolveOptionalIntegerOption } from "noxil/plugin-sdk/number-runtime";
import { readRuntimeConfig as getRuntimeConfig } from "noxil/plugin-sdk/runtime-config-snapshot";

export function resolveRuntimeImageSanitization(
  getConfig: () => NoxilConfig = getRuntimeConfig,
): { maxDimensionPx: number } | undefined {
  const maxDimensionPx = resolveOptionalIntegerOption(
    getConfig().agents?.defaults?.imageMaxDimensionPx,
    { min: 1 },
  );
  if (maxDimensionPx === undefined) {
    return undefined;
  }
  return { maxDimensionPx };
}
