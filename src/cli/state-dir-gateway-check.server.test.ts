import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createNoxilTestInstance,
  type NoxilTestInstance,
} from "../../test/helpers/noxil-test-instance.js";
import * as gatewayCall from "../gateway/call.js";
import { resolveRuntimeWorkerArgv, resolveRuntimeWorkerUrl } from "../infra/runtime-worker-url.js";
import { stateDirGatewayFixtureEntrypoint } from "./cli-entrypoint.test-support.js";
import { checkCliGatewayStateDir, type GatewayHello } from "./state-dir-gateway-check.js";

describe("state-dir guard with a real token Gateway", () => {
  const token = "state-dir-test-token";
  let gateway: NoxilTestInstance;
  let hello: GatewayHello | undefined;
  const check = (authenticated = true) =>
    checkCliGatewayStateDir({
      command: "noxil channels add",
      config: {
        gateway: {
          mode: "local",
          port: gateway.port,
          auth: { mode: "token", ...(authenticated ? { token } : {}) },
        },
      },
    });

  const setCliStateDir = (stateDir: string) => {
    vi.stubEnv("NOXIL_STATE_DIR", stateDir);
    vi.stubEnv("NOXIL_CONFIG_PATH", path.join(stateDir, "noxil.json"));
  };

  beforeAll(async () => {
    gateway = await createNoxilTestInstance({
      name: "state-dir-server",
      entrypoint: resolveRuntimeWorkerArgv(
        resolveRuntimeWorkerUrl(stateDirGatewayFixtureEntrypoint),
      ),
      gatewayCommandPrefix: [process.execPath],
      gatewayToken: token,
      config: { gateway: { mode: "local" }, hooks: { enabled: false } },
      env: { NOXIL_TEST_GATEWAY_TOKEN: token, NOXIL_DISABLE_BUNDLED_PLUGINS: "1" },
    });
    gateway.env.NOXIL_GATEWAY_PORT = String(gateway.port);
    await gateway.startGateway();
  }, 120_000);

  beforeEach(() => {
    vi.stubEnv("HOME", path.join(gateway.state.root, "cli-home"));
    setCliStateDir(gateway.state.root);
    vi.stubEnv("NOXIL_GATEWAY_PORT", String(gateway.port));
    vi.stubEnv("NOXIL_SYSTEMD_UNIT", `noxil-state-dir-server-${process.pid}`);
    hello = undefined;
    const callGateway = gatewayCall.callGateway;
    vi.spyOn(gatewayCall, "callGateway").mockImplementation((options) =>
      callGateway({
        ...options,
        onHelloOk(value) {
          hello = value;
          options.onHelloOk?.(value);
        },
      }),
    );
  });

  afterEach(() => vi.restoreAllMocks());

  afterAll(async () => {
    vi.unstubAllEnvs();
    await gateway.cleanup();
  });

  it("allows matching authenticated hello paths", async () => {
    setCliStateDir(gateway.stateDir);
    await expect(check()).resolves.toEqual({ kind: "allow" });
    expect(hello).toMatchObject({
      snapshot: {
        stateDir: gateway.stateDir,
        configPath: path.join(gateway.stateDir, "noxil.json"),
      },
      auth: { scopes: expect.arrayContaining(["operator.admin"]) },
    });
  });

  it("refuses mismatched authenticated hello paths", async () => {
    const outcome = await check();

    expect(outcome).toMatchObject({
      kind: "refuse",
      message: expect.stringContaining(gateway.stateDir),
    });
    expect(outcome).toHaveProperty("message", expect.stringContaining("live Gateway"));
  });

  it("warns when a tokenless CLI can prove only the Gateway protocol", async () => {
    await expect(check(false)).resolves.toMatchObject({ kind: "warn" });
  });
});
