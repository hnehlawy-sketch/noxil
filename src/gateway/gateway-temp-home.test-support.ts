import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { captureEnv, deleteTestEnvValue, setTestEnvValue } from "../test-utils/env.js";
import { GATEWAY_STARTUP_MUTATED_ENV_KEYS } from "./test-helpers.env.js";

export const GATEWAY_TEST_ENV_KEYS = [
  "HOME",
  ...GATEWAY_STARTUP_MUTATED_ENV_KEYS,
  "NOXIL_STATE_DIR",
  "NOXIL_CONFIG_PATH",
  "NOXIL_GATEWAY_TOKEN",
  "NOXIL_TEST_GATEWAY_OVERRIDE_TOKEN",
  "NOXIL_TEST_RUNTIME_OVERRIDE_TOKEN",
  "NOXIL_TEST_MINIMAL_GATEWAY",
  "NOXIL_SKIP_CHANNELS",
  "NOXIL_SKIP_GMAIL_WATCHER",
  "NOXIL_SKIP_CRON",
  "NOXIL_SKIP_CANVAS_HOST",
  "NOXIL_SKIP_BROWSER_CONTROL_SERVER",
  "NOXIL_SKIP_PROVIDERS",
  "NOXIL_BUNDLED_PLUGINS_DIR",
  "NOXIL_DISABLE_BUNDLED_PLUGINS",
] as const;

async function createEmptyBundledPluginsDir(tempHome: string): Promise<string> {
  const bundledPluginsDir = path.join(tempHome, "noxil-test-empty-bundled-plugins");
  await fs.mkdir(bundledPluginsDir, { recursive: true });
  return bundledPluginsDir;
}

export async function createGatewayConfigPath(tempHome: string): Promise<string> {
  const configPath = path.join(tempHome, ".noxil", "noxil.json");
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  return configPath;
}

export async function removeGatewayTempHome(tempHome: string): Promise<void> {
  await fs.rm(tempHome, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 50,
  });
}

export async function setupGatewayTempHome(params: { prefix: string; minimalGateway?: boolean }) {
  const envSnapshot = captureEnv([...GATEWAY_TEST_ENV_KEYS]);

  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), params.prefix));
  await fs.mkdir(path.join(tempHome, ".noxil"), { mode: 0o700 });
  setTestEnvValue("HOME", tempHome);
  setTestEnvValue("NOXIL_STATE_DIR", path.join(tempHome, ".noxil"));
  deleteTestEnvValue("NOXIL_CONFIG_PATH");
  setTestEnvValue("NOXIL_SKIP_CHANNELS", "1");
  setTestEnvValue("NOXIL_SKIP_GMAIL_WATCHER", "1");
  setTestEnvValue("NOXIL_SKIP_CRON", "1");
  setTestEnvValue("NOXIL_SKIP_CANVAS_HOST", "1");
  setTestEnvValue("NOXIL_SKIP_BROWSER_CONTROL_SERVER", "1");
  setTestEnvValue("NOXIL_SKIP_PROVIDERS", "1");
  if (params.minimalGateway) {
    setTestEnvValue("NOXIL_TEST_MINIMAL_GATEWAY", "1");
  } else {
    deleteTestEnvValue("NOXIL_TEST_MINIMAL_GATEWAY");
  }

  const workspaceDir = path.join(tempHome, "noxil");
  await fs.mkdir(workspaceDir, { recursive: true });
  setTestEnvValue("NOXIL_BUNDLED_PLUGINS_DIR", await createEmptyBundledPluginsDir(tempHome));
  setTestEnvValue("NOXIL_DISABLE_BUNDLED_PLUGINS", "1");
  return { envSnapshot, tempHome, workspaceDir };
}
