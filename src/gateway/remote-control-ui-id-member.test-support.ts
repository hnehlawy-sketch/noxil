import { on, once } from "node:events";
import type { Server } from "node:http";
import path from "node:path";
import { assert, expect } from "vitest";
import { WebSocket } from "ws";
import {
  formatIrohEndpointKey,
  INGRESS_HEADERS,
} from "../../packages/noxil-id-protocol/src/index.js";
import { upsertSessionEntryCore } from "../config/sessions/session-accessor.js";
import {
  ensureCanonicalUserProfileForNoxilIdIdentity,
  setCanonicalUserProfileRole,
} from "../state/user-profile-writes.js";
import type { NoxilTestState } from "../test-utils/noxil-test-state.js";
import { readStoredClaw, writeStoredClaw } from "./noxil-id/claw-store.js";
import { setDeviceTokenBindingOwner } from "./noxil-id/device-token-binding.js";
import { startNoxilIdIngressListener } from "./noxil-id/ingress-listener.js";
import { linkedClaw } from "./noxil-id/noxil-id.test-support.js";
import { createNoxilIdRemovalEffects } from "./noxil-id/removal-effects.js";
import { createNoxilIdService } from "./noxil-id/service.js";
import {
  setNoxilIdTunnelPrincipalLookup,
  setNoxilIdTunnelPrincipalResolver,
} from "./noxil-id/tunnel-principal.js";
import { invalidateOperatorRolePolicy } from "./operator-role-policy.js";
import type { Peer, IngressFrame } from "./remote-control-ui-ingress.integration.test-support.js";
import type { GatewayRequestContext } from "./server-methods/types.js";
import type { GatewayClientRegistry } from "./server/client-registry.js";

export async function createIdRelayMember(params: {
  state: NoxilTestState;
  clients: GatewayClientRegistry;
  context: GatewayRequestContext;
  gatewayServer: () => Server;
  origin: string;
}) {
  const accountId = "relay-member";
  const peerKey = formatIrohEndpointKey(new Uint8Array(32).fill(187));
  const profile = await ensureCanonicalUserProfileForNoxilIdIdentity({ accountId });
  // Local authority survives removal; only the ID-origin approval must end.
  await setCanonicalUserProfileRole(profile.id, "admin", {
    onCommitted: invalidateOperatorRolePolicy,
  });
  await upsertSessionEntryCore(
    { agentId: "main", sessionKey: `agent:main:ingress-${profile.id}` },
    {
      sessionId: `ingress-${profile.id}`,
      updatedAt: Date.now(),
      createdActor: { type: "human", source: "profile", id: profile.id },
      visibility: "draft",
    },
  );
  const claw = await linkedClaw({ read: readStoredClaw, write: writeStoredClaw });
  expect(
    await claw.authority.submit(
      await claw.sign({
        op: "add",
        account_id: accountId,
        role: "operator",
        peer_keys: [peerKey],
        invite_id: null,
      }),
      "tunnel",
    ),
  ).toMatchObject({ ok: true });
  setDeviceTokenBindingOwner({
    lookup: (id, role) => claw.authority.tokenBinding(id, role),
    record: (id, role, key) => claw.authority.bindToken(id, role, key),
    forget: (tokens) => claw.authority.unbindTokens(tokens),
    reportMismatch() {},
  });
  setNoxilIdTunnelPrincipalResolver((key) => claw.authority.resolvePeer(key));
  setNoxilIdTunnelPrincipalLookup(
    (key) => claw.authority.currentPeer(key),
    async () => {
      await claw.authority.load();
    },
  );
  const service = createNoxilIdService({
    getConfig: () => ({ enabled: true }),
    getStateDir: () => params.state.stateDir,
    getGatewayServer: params.gatewayServer,
    createAuthority: async () => claw.authority,
    log: { info() {}, warn() {} },
  });
  service.bindEffects(async () =>
    createNoxilIdRemovalEffects({
      clients: () => params.clients,
      context: () => params.context,
      log: { warn() {} },
    }),
  );
  const tunnel = await startNoxilIdIngressListener({
    socketPath: path.join(params.state.stateDir, "relay-id", "ingress.sock"),
    gatewayServer: params.gatewayServer,
    log: { warn() {} },
  });
  let socket: WebSocket | undefined;
  return {
    profileId: profile.id,
    async open(): Promise<Peer> {
      socket = new WebSocket(`ws+unix:${tunnel.socketPath}:/claw`, {
        origin: params.origin,
        headers: {
          [INGRESS_HEADERS.proxyToken]: tunnel.proxyToken,
          [INGRESS_HEADERS.peerKey]: peerKey,
        },
      });
      const active = socket;
      const messages = on(active, "message");
      await once(active, "open");
      return {
        send: (frame) =>
          new Promise<void>((resolve, reject) => {
            active.send(JSON.stringify(frame), (error) => (error ? reject(error) : resolve()));
          }),
        read: async () => {
          const frame = await messages.next();
          assert(!frame.done, "ID socket closed before its response");
          return JSON.parse(String(frame.value[0])) as IngressFrame;
        },
        close: async () => {
          active.close();
          await messages.return?.();
        },
      };
    },
    async remove() {
      assert(socket, "Missing admitted ID socket");
      const closed = once(socket, "close");
      expect(
        await service.submitStatement(
          "tunnel",
          await claw.sign({
            op: "remove",
            account_id: accountId,
          }),
        ),
      ).toMatchObject({ ok: true });
      await closed;
      expect((await readStoredClaw())?.authority?.members).not.toHaveProperty(accountId);
    },
    async close() {
      socket?.terminate();
      await service.stop();
      setDeviceTokenBindingOwner(undefined);
      setNoxilIdTunnelPrincipalResolver(undefined);
      setNoxilIdTunnelPrincipalLookup(undefined);
      await tunnel.close();
    },
  };
}
