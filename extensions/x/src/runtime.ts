import type { PluginRuntime } from "noxil/plugin-sdk/core";
import { createPluginRuntimeStore } from "noxil/plugin-sdk/runtime-store";

const store = createPluginRuntimeStore<PluginRuntime>({
  pluginId: "x",
  errorMessage: "X runtime not initialized",
});
export const getXRuntime = store.getRuntime;
export const setXRuntime = store.setRuntime;
