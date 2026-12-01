import { createPluginStateKeyedStoreForTests } from "noxil/plugin-sdk/plugin-state-test-runtime";
import { setRuntimeConfigSnapshot } from "noxil/plugin-sdk/runtime-config-snapshot";
import type { NoxilTestState } from "noxil/plugin-sdk/test-state";

export async function setupMaintenance(state: NoxilTestState, cdpUrl: string) {
  const remote = { driver: "existing-session" as const, cdpUrl };
  const config = { browser: { profiles: { remote } } };
  await state.writeConfig(config);
  setRuntimeConfigSnapshot(config);
  const { initializeBrowserSessionTabStore, getBrowserSessionTabStore } =
    await import("./src/browser/session-tab-store.js");
  initializeBrowserSessionTabStore({
    state: {
      openKeyedStore: (options) => createPluginStateKeyedStoreForTests("browser", options),
    },
  });
  return { config, store: getBrowserSessionTabStore() };
}
