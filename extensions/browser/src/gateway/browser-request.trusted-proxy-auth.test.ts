import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expectDefined } from "@noxil/normalization-core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFreePort } from "../browser/test-port.js";
import { makeRequest } from "./browser-request.test-support.js";

// mock-isolation: these tests start Browser control, not a Chrome process.
vi.mock("../browser/chrome.js", () => ({
  diagnoseChromeCdp: vi.fn(async () => ({ ok: false })),
  formatChromeCdpDiagnostic: vi.fn(() => "not reachable"),
  isChromeCdpReady: vi.fn(async () => false),
  isChromeReachable: vi.fn(async () => false),
  launchNoxilChrome: vi.fn(async () => {
    throw new Error("launch should not be needed for status");
  }),
  resolveNoxilUserDataDir: vi.fn(() => "/tmp/noxil-browser"),
  stopNoxilChrome: vi.fn(async () => {}),
}));

const { browserHandlers } = await import("./browser-request.js");
const { stopBrowserControlService } = await import("../control-service.js");
const { startBrowserControlServerFromConfig, stopBrowserControlServer } =
  await import("../server.js");
const { getBridgeAuthForPort } = await import("../browser/bridge-auth-registry.js");
const { captureRuntimeConfigAsyncReader, clearConfigCache, clearRuntimeConfigSnapshot } =
  await import("noxil/plugin-sdk/runtime-config-snapshot");

let root = "";
let configPath = "";
function configFiles() {
  return fs.readdirSync(path.dirname(configPath)).filter((name) => name.includes("noxil"));
}

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "noxil-browser-tp-")));
  configPath = path.join(root, "config", "noxil.json");
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  // Browser control derives its port from the Gateway port (+2); keep both free.
  const gatewayPort = (await getFreePort()) - 2;
  const config = {
    gateway: {
      mode: "local",
      port: gatewayPort,
      trustedProxies: ["127.0.0.1"],
      auth: {
        mode: "trusted-proxy",
        trustedProxy: { userHeader: "x-forwarded-user", allowLoopback: true },
      },
    },
    browser: { enabled: true, defaultProfile: "noxil" },
  };
  fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  vi.stubEnv("NOXIL_STATE_DIR", path.join(root, "state"));
  vi.stubEnv("NOXIL_CONFIG_PATH", configPath);
  // Credential bootstrap is skipped under test environments; exercise the production path.
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VITEST", "0");
  clearConfigCache();
  clearRuntimeConfigSnapshot();
  // The Gateway prepares its runtime snapshot from the config file at startup.
  await captureRuntimeConfigAsyncReader()();
});

afterEach(async () => {
  await stopBrowserControlService();
  await stopBrowserControlServer();
  vi.unstubAllEnvs();
  clearConfigCache();
  clearRuntimeConfigSnapshot();
  fs.rmSync(root, { recursive: true, force: true });
});

it("lazily starts Browser control on the first request without writing Gateway auth", async () => {
  const before = fs.readFileSync(configPath, "utf8");
  const filesBefore = configFiles();
  const respond = vi.fn();

  await browserHandlers["browser.request"](
    makeRequest({ method: "GET", path: "/", query: { profile: "noxil" } }, { respond }),
  );

  expect(respond.mock.calls[0]).toMatchObject([true, { enabled: true, profile: "noxil" }]);
  expect(fs.readFileSync(configPath, "utf8")).toBe(before);
  expect(configFiles()).toEqual(filesBefore);
});

it("authenticates the HTTP listener with a process-local password instead of gateway.auth.password", async () => {
  const before = fs.readFileSync(configPath, "utf8");

  const state = await startBrowserControlServerFromConfig();

  const port = expectDefined(state?.port, "browser control port");
  const auth = expectDefined(getBridgeAuthForPort(port), "listener credential");
  const url = `http://127.0.0.1:${port}/?profile=noxil`;
  expect((await fetch(url)).status).toBe(401);
  const authorized = await fetch(url, {
    headers: { "x-noxil-password": expectDefined(auth.password, "password") },
  });
  expect(authorized.status).toBe(200);
  expect(await authorized.json()).toMatchObject({ enabled: true, profile: "noxil" });
  expect(fs.readFileSync(configPath, "utf8")).toBe(before);
});
