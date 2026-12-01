import path from "node:path";

// Gateway startup rewrites these process-wide values. Manual in-process test
// owners must snapshot them so later files never inherit a closed server or stale PATH.
export const GATEWAY_STARTUP_MUTATED_ENV_KEYS = [
  "PATH",
  "NOXIL_GATEWAY_PORT",
  "NOXIL_PATH_BOOTSTRAPPED",
] as const;

export const GATEWAY_TEST_ENV_KEYS = [
  "HOME",
  "USERPROFILE",
  ...GATEWAY_STARTUP_MUTATED_ENV_KEYS,
  "NOXIL_STATE_DIR",
  "NOXIL_CONFIG_PATH",
  "NOXIL_AGENT_DIR",
  "NOXIL_GATEWAY_TOKEN",
  "NOXIL_SKIP_BROWSER_CONTROL_SERVER",
  "NOXIL_SKIP_GMAIL_WATCHER",
  "NOXIL_SKIP_CANVAS_HOST",
  "NOXIL_BUNDLED_PLUGINS_DIR",
  "NOXIL_DISABLE_BUNDLED_PLUGINS",
  "NOXIL_SKIP_CHANNELS",
  "NOXIL_SKIP_PROVIDERS",
  "NOXIL_SKIP_CRON",
  "NOXIL_TEST_MINIMAL_GATEWAY",
] as const;

export const KERNEL_TEST_ENV = {
  NOXIL_GATEWAY_PASSWORD: undefined,
  NOXIL_GATEWAY_TOKEN: undefined,
  NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
  NOXIL_SKIP_CANVAS_HOST: "1",
  NOXIL_SKIP_CHANNELS: "1",
  NOXIL_SKIP_CRON: "1",
  NOXIL_SKIP_GMAIL_WATCHER: "1",
  NOXIL_SKIP_PROVIDERS: "1",
  NOXIL_TEST_MINIMAL_GATEWAY: "1",
  VITEST: "1",
};

export function kernelGatewayTestStateOptions(label: string) {
  return {
    label,
    env: {
      ...KERNEL_TEST_ENV,
      VITEST: process.env.VITEST,
      NOXIL_TEST_MINIMAL_GATEWAY: undefined,
      NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
    },
  };
}

export function createGatewayBackgroundTestEnv(token: string) {
  return {
    NOXIL_GATEWAY_TOKEN: token,
    NOXIL_SKIP_CHANNELS: "1",
    NOXIL_SKIP_GMAIL_WATCHER: "1",
    NOXIL_SKIP_CRON: "1",
    NOXIL_SKIP_CANVAS_HOST: "1",
    NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
    NOXIL_SKIP_PROVIDERS: "1",
    NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
  };
}

export function createPluginEnabledGatewayTestEnv() {
  return {
    NOXIL_TEST_MINIMAL_GATEWAY: undefined,
    NOXIL_SKIP_CHANNELS: "1",
    NOXIL_SKIP_GMAIL_WATCHER: "1",
    NOXIL_SKIP_CRON: "1",
    NOXIL_SKIP_CANVAS_HOST: "1",
    NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
    NOXIL_DISABLE_BUNDLED_PLUGINS: undefined,
  };
}

export function createAuthorityGatewayTestEnv() {
  return {
    NOXIL_TEST_MINIMAL_GATEWAY: undefined,
    NOXIL_SKIP_CHANNELS: "1",
    NOXIL_SKIP_CRON: "1",
    NOXIL_DISABLE_BONJOUR: "1",
    NOXIL_SKIP_GMAIL_WATCHER: "1",
    NOXIL_SKIP_CANVAS_HOST: "1",
    NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
    NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
  };
}

/** Captures values that in-process Gateway startup can mutate. */
export function snapshotGatewayStartupEnv(): Record<string, string | undefined> {
  return Object.fromEntries(GATEWAY_STARTUP_MUTATED_ENV_KEYS.map((key) => [key, process.env[key]]));
}

export function createGatewayArtifactTestEnv(root: string, state: string, configPath: string) {
  return {
    NOXIL_HOME: root,
    NOXIL_STATE_DIR: state,
    NOXIL_CONFIG_PATH: configPath,
    NOXIL_SKIP_CHANNELS: "1",
    NOXIL_SKIP_GMAIL_WATCHER: "1",
    NOXIL_SKIP_CRON: "1",
    NOXIL_SKIP_CANVAS_HOST: "1",
    NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
    NOXIL_SKIP_PROVIDERS: "1",
    NOXIL_DISABLE_BUNDLED_PLUGINS: "0",
    NOXIL_BUNDLED_PLUGINS_DIR: path.resolve("dist/extensions"),
  };
}

export const PROVIDER_AUTH_INTEGRATION_ENV = {
  NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
  NOXIL_BUNDLED_PLUGINS_DIR: undefined,
  NOXIL_OAUTH_DIR: undefined,
  NOXIL_GATEWAY_URL: undefined,
  NOXIL_GATEWAY_PORT: undefined,
  NOXIL_GATEWAY_TOKEN: undefined,
  NOXIL_GATEWAY_PASSWORD: undefined,
};

export const MODELS_AUTH_INTEGRATION_ENV = {
  NOXIL_TEST_MINIMAL_GATEWAY: "0",
  NOXIL_SKIP_CHANNELS: "1",
  NOXIL_SKIP_GMAIL_WATCHER: "1",
  NOXIL_SKIP_CRON: "1",
  NOXIL_SKIP_CANVAS_HOST: "1",
  NOXIL_SKIP_BROWSER_CONTROL_SERVER: "1",
  NOXIL_DISABLE_BUNDLED_PLUGINS: "1",
};

export const WITHOUT_OPENAI_ENV_AUTH = {
  CODEX_API_KEY: undefined,
  CODEX_HOME: "/__noxil_models_list_test__/codex",
  OPENAI_API_KEY: undefined,
  OPENAI_BASE_URL: undefined,
  OPENAI_OAUTH_TOKEN: undefined,
  CHATGPT_OAUTH_TOKEN: undefined,
} as const;
