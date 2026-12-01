import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import {
  readRuntimeConfig as getRuntimeConfig,
  getRuntimeConfigSourceSnapshot,
} from "noxil/plugin-sdk/runtime-config-snapshot";

export function loadBrowserConfigForRuntimeRefresh(): NoxilConfig {
  return getRuntimeConfigSourceSnapshot() ?? getRuntimeConfig();
}
