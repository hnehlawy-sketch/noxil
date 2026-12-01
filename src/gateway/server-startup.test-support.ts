import { createNoxilTestState } from "../test-utils/noxil-test-state.js";
import type { GatewayServerOptions } from "./server-public.js";

export async function createStartupTestState(
  label: string,
  env: Record<string, string | undefined> = {
    NOXIL_GATEWAY_PASSWORD: undefined,
    NOXIL_GATEWAY_TOKEN: undefined,
  },
) {
  const state = await createNoxilTestState({
    label,
    layout: "home",
    env: {
      NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
      NOXIL_SKIP_CANVAS_HOST: "1",
      NOXIL_SKIP_CHANNELS: "1",
      NOXIL_SKIP_CRON: "1",
      NOXIL_SKIP_GMAIL_WATCHER: "1",
      NOXIL_SKIP_PROVIDERS: "1",
      NOXIL_TEST_MINIMAL_GATEWAY: "1",
      VITEST: "1",
      ...env,
    },
  });
  return Object.assign(state, { [Symbol.asyncDispose]: state.cleanup });
}

export function gatewayStartupOptions(token: string): GatewayServerOptions {
  return {
    auth: { mode: "token", token },
    bind: "loopback",
    controlUiEnabled: false,
    sidecarStartup: "defer",
  };
}
