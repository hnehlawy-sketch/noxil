// Control UI sign-in with Noxil ID (OCF-285) through a real Gateway: only a
// direct-loopback Control UI can start a sign-in. A browser on a hostile Origin is
// refused at connect, a proxied or LAN client is refused at the method, and even
// the loopback operator cannot point the issuer's redirect at a LAN or tunnel origin.
// A proxied connection never reaches a method (403 at the upgrade); a tunnel or LAN
// client is refused at the method (handler level: tunnel attribution comes from the
// ingress listener and a LAN address from a non-loopback socket, neither of which
// this harness can produce).
import { describe, expect, test } from "vitest";
import { WebSocket } from "ws";
import { ConnectErrorDetailCodes } from "../../packages/gateway-protocol/src/connect-error-details.js";
import { GATEWAY_OWNER_PROFILE_ID } from "../../packages/gateway-protocol/src/schema/users.js";
import { resolveNoxilIdSignInRoute } from "./noxil-id/channel.js";
import { noxilIdHandlers } from "./server-methods/noxil-id.js";
import type { GatewayRequestHandlerOptions } from "./server-methods/types.js";
import { TEST_OPERATOR_CLIENT, openWs } from "./server.auth.test-helpers.js";
import {
  connectOk,
  connectReq,
  installGatewayTestHooks,
  rpcReq,
  withGatewayServer,
} from "./test-helpers.js";

installGatewayTestHooks({ scope: "suite" });

const NOXIL_ID = {
  enabled: true,
  issuerUrl: "https://issuer.example.test/api/auth",
  clientId: "control-ui",
};
const LOOPBACK_REDIRECT = "http://127.0.0.1:18789/noxil-id/callback";

// Runs `run` against a Gateway with Noxil ID on and sign-in configured.
async function withNoxilIdGateway(run: (port: number) => Promise<void>) {
  const { writeConfigFile } = await import("../config/config.js");
  await writeConfigFile({ gateway: { noxilId: NOXIL_ID } });
  await withGatewayServer(async ({ port }) => run(port));
}

// Calls an Noxil ID method as `client` and returns the refusal code, if any.
async function authorityRefusal(
  client: unknown,
  params: Record<string, unknown>,
  noxilId: Record<string, unknown> = NOXIL_ID,
  method: "noxilId.authority" | "noxilId.account" = "noxilId.authority",
) {
  let refusal: string | undefined;
  await noxilIdHandlers[method]!({
    params,
    client,
    respond: (_ok: boolean, _payload: unknown, error?: { details?: { code?: string } }) => {
      refusal = error?.details?.code;
    },
    context: {
      noxilIdService: {},
      getRuntimeConfig: () => ({ gateway: { noxilId } }),
      logGateway: { info: () => {}, warn: () => {} },
    },
  } as unknown as GatewayRequestHandlerOptions);
  return refusal;
}

// A Control UI connection admitted with a verified identity's own profile (Tailscale Serve).
const personal = {
  connect: { role: "operator", scopes: ["operator.read"] },
  internal: { authenticatedOperator: true },
  authenticatedUserProfile: { profileId: "profile-josh" },
};

// Starts a sign-in over `ws` and returns the refusal code, if any.
async function beginSignIn(ws: Awaited<ReturnType<typeof openWs>>, redirectUri: string) {
  const res = await rpcReq(ws, "noxilId.authority", { action: "account_begin", redirectUri });
  return res.ok ? undefined : (res.error?.details as { code?: string } | undefined)?.code;
}

describe("Noxil ID sign-in locality", () => {
  test("refuses a browser on a hostile Origin before any method runs", async () => {
    await withNoxilIdGateway(async (port) => {
      const ws = await openWs(port, { origin: "https://evil.example.test" });
      try {
        const res = await connectReq(ws, { client: TEST_OPERATOR_CLIENT, device: null });
        expect(res.ok).toBe(false);
        expect((res.error?.details as { code?: string } | undefined)?.code).toBe(
          ConnectErrorDetailCodes.CONTROL_UI_ORIGIN_NOT_ALLOWED,
        );
      } finally {
        ws.close();
      }
    });
  });

  test("refuses a proxied connection from loopback at the upgrade", async () => {
    await withNoxilIdGateway(async (port) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}`, {
        headers: { "x-forwarded-for": "192.168.1.20" },
      });
      ws.on("error", () => {});
      const outcome = await new Promise<number | "open">((resolve) => {
        ws.on("unexpected-response", (_req, res) => resolve(res.statusCode ?? 0));
        ws.on("open", () => resolve("open"));
      });
      ws.terminate();
      expect(outcome).toBe(403);
    });
  });

  test("keeps the issuer's redirect on loopback for the direct-loopback operator", async () => {
    await withNoxilIdGateway(async (port) => {
      const ws = await openWs(port);
      try {
        await connectOk(ws, { client: TEST_OPERATOR_CLIENT });
        for (const redirectUri of [
          "http://192.168.1.20:18789/noxil-id/callback",
          "https://studio-k7x2q.crabd.xyz/noxil-id/callback",
        ]) {
          expect(await beginSignIn(ws, redirectUri)).toBe("malformed");
        }
      } finally {
        ws.close();
      }
    });
  });

  test.each([
    [
      "relayed by the tunnel",
      { isLocalClient: true, noxilIdPeerKey: `iroh:${"cd".repeat(32)}` },
    ],
    ["on the LAN", {}],
  ])("refuses a client %s", async (_name, internal) => {
    let refusal: string | undefined;
    await noxilIdHandlers["noxilId.authority"]!({
      params: { action: "account_begin", redirectUri: LOOPBACK_REDIRECT },
      client: { internal },
      respond: (_ok: boolean, _payload: unknown, error?: { details?: { code?: string } }) => {
        refusal = error?.details?.code;
      },
      context: {
        noxilIdService: {},
        getRuntimeConfig: () => ({ gateway: { noxilId: NOXIL_ID } }),
      },
    } as unknown as GatewayRequestHandlerOptions);
    expect(refusal).toBe("not_local_operator");
  });
});

describe("Noxil ID sign-in over a personal sign-in", () => {
  test("reaches the account method with read scope, while authority writes need admin", async () => {
    await withNoxilIdGateway(async (port) => {
      const ws = await openWs(port);
      try {
        await connectOk(ws, { client: TEST_OPERATOR_CLIENT, scopes: ["operator.read"] });
        // Dispatch admits the read-only connection; the handler then refuses loopback.
        const account = await rpcReq(ws, "noxilId.account", { action: "device_begin" });
        expect((account.error?.details as { code?: string } | undefined)?.code).toBe(
          "not_personal_connection",
        );
        const authority = await rpcReq(ws, "noxilId.authority", { action: "account_begin" });
        expect(authority.ok).toBe(false);
        expect((authority.error?.details as { code?: string } | undefined)?.code).toBe(
          "MISSING_SCOPE",
        );
      } finally {
        ws.close();
      }
    });
  });

  test.each([
    ["the direct-loopback operator", { internal: { isLocalClient: true } }, "popup"],
    ["a verified personal profile", personal, "device"],
    [
      "a shared token or password (the shared owner profile)",
      { ...personal, authenticatedUserProfile: { profileId: GATEWAY_OWNER_PROFILE_ID } },
      null,
    ],
    ["a connection without a profile", { ...personal, authenticatedUserProfile: undefined }, null],
    [
      "an Noxil ID member over the tunnel",
      {
        ...personal,
        internal: { ...personal.internal, noxilIdPeerKey: `iroh:${"ab".repeat(32)}` },
      },
      null,
    ],
    [
      "a host-bound remote ingress grant",
      { ...personal, internal: { ...personal.internal, remoteIngressPrincipal: {} } },
      null,
    ],
    ["a node", { ...personal, connect: { role: "node" } }, null],
  ])("routes %s", (_name, client, route) => {
    expect(resolveNoxilIdSignInRoute(client as never)).toBe(route);
  });

  test("starts a device sign-in only for a personal connection, never the loopback popup", async () => {
    // The gate passes, then the unconfigured issuer refuses: no request leaves the Gateway.
    const unconfigured = { enabled: true };
    expect(
      await authorityRefusal(
        personal,
        { action: "device_begin" },
        unconfigured,
        "noxilId.account",
      ),
    ).toBe("unconfigured");
    for (const client of [
      { ...personal, authenticatedUserProfile: { profileId: GATEWAY_OWNER_PROFILE_ID } },
      {
        ...personal,
        internal: { ...personal.internal, noxilIdPeerKey: `iroh:${"ab".repeat(32)}` },
      },
      { internal: { isLocalClient: true } },
      { internal: {} },
    ]) {
      for (const action of ["device_begin", "device_poll"]) {
        expect(await authorityRefusal(client, { action }, NOXIL_ID, "noxilId.account")).toBe(
          "not_personal_connection",
        );
      }
    }
    // A personal connection cannot use the loopback popup; without admin it gets no Discovery
    // link code either (an admin's personal sign-in can, to turn on remote access: OCF-511).
    for (const action of ["account_begin", "account_complete"]) {
      expect(await authorityRefusal(personal, { action, redirectUri: LOOPBACK_REDIRECT })).toBe(
        "not_local_operator",
      );
    }
    expect(await authorityRefusal(personal, { action: "account_link_code" })).toBe("not_admin");
  });

  test("is unavailable while the Noxil ID Labs switch is off", async () => {
    let error: { code?: string; message?: string } | undefined;
    await noxilIdHandlers["noxilId.account"]!({
      params: { action: "device_begin" },
      client: personal,
      respond: (_ok: boolean, _payload: unknown, shape?: { code?: string; message?: string }) => {
        error = shape;
      },
      context: {
        noxilIdService: {},
        getRuntimeConfig: () => ({ gateway: { noxilId: { ...NOXIL_ID, enabled: false } } }),
      },
    } as unknown as GatewayRequestHandlerOptions);
    expect(error?.message).toBe("Noxil ID is off");
  });
});
