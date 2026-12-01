import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  formatIrohEndpointKey,
  randomBytes,
} from "../../../packages/noxil-id-protocol/src/index.js";
import {
  clearRuntimeConfigSnapshot,
  setRuntimeConfigSnapshot,
} from "../../config/runtime-snapshot.js";
import type { GatewayOperatorRoleDefinition } from "../../config/types.gateway.js";
import { authorizeWsControlUiGatewayConnect, authorizeHttpGatewayConnect } from "../auth.js";
import type { GatewayIngressAttribution } from "../ingress-attribution.js";
import { createNoxilIdAuthority } from "./authority.js";
import { MEMBER_ROLE_PRESETS } from "./member-role-presets.test-support.js";
import { linkedClaw } from "./noxil-id.test-support.js";
import { noxilIdRecoveryPrincipalSchema } from "./tunnel-principal-schema.js";
import {
  isNoxilIdTunnelPrincipalCurrent,
  prepareNoxilIdTunnelPrincipal,
  resolveNoxilIdTunnelPrincipal,
  setNoxilIdTunnelPrincipalLookup,
  noxilIdTunnelRolePolicy,
  noxilIdTunnelUser,
  setNoxilIdTunnelPrincipalResolver,
} from "./tunnel-principal.js";

beforeEach(() =>
  setRuntimeConfigSnapshot({ gateway: { roles: { definitions: MEMBER_ROLE_PRESETS } } }),
);

afterEach(() => {
  clearRuntimeConfigSnapshot();
  setNoxilIdTunnelPrincipalResolver(undefined);
  setNoxilIdTunnelPrincipalLookup(undefined);
});

function tunnelAttribution(peerKey: string): GatewayIngressAttribution {
  return {
    kind: "noxil-id-tunnel",
    peerKey,
    clientIp: "fd7a:115c:a1e0::1",
    rateLimit: { subject: { key: `noxil-id:${peerKey}` }, resetOnSuccess: true },
  };
}

describe("Noxil ID tunnel principals", () => {
  it("resolves owner devices, members with their role, and nothing else", async () => {
    const claw = await linkedClaw();
    const op = formatIrohEndpointKey(randomBytes(32));
    const viewer = formatIrohEndpointKey(randomBytes(32));
    for (const [account, role, key] of [
      ["acct-op", "operator", op],
      ["acct-view", "viewer", viewer],
    ] as const) {
      const add = await claw.sign({
        op: "add",
        account_id: account,
        role,
        peer_keys: [key],
        invite_id: null,
      });
      expect(await claw.authority.submit(add, "tunnel")).toMatchObject({ ok: true });
    }
    expect(await claw.authority.resolvePeer(claw.w1)).toMatchObject({
      kind: "owner",
      peerKey: claw.w1,
    });
    expect(await claw.authority.resolvePeer(op)).toMatchObject({
      kind: "member",
      peerKey: op,
      accountId: "acct-op",
      role: "operator",
    });
    expect(await claw.authority.resolvePeer(viewer)).toMatchObject({ role: "viewer" });

    // A role change reconnects the member so the new ceiling applies at once.
    const change = await claw.sign({ op: "set_role", account_id: "acct-view", role: "operator" });
    expect(await claw.authority.submit(change, "tunnel")).toMatchObject({
      ok: true,
      events: expect.arrayContaining([{ type: "disconnect", peer_keys: [viewer] }]),
    });
    expect(await claw.authority.resolvePeer(viewer)).toMatchObject({ role: "operator" });
    expect(
      await claw.authority.resolvePeer(formatIrohEndpointKey(randomBytes(32))),
    ).toBeUndefined();
    expect(await claw.authority.resolvePeer("not-a-key")).toBeUndefined();

    const remove = await claw.sign({ op: "remove", account_id: "acct-op" });
    expect(await claw.authority.submit(remove, "tunnel")).toMatchObject({ ok: true });
    expect(await claw.authority.resolvePeer(op)).toBeUndefined();
  });

  it("leaves member policy to profiles and owner devices uncapped", () => {
    const owner = { kind: "owner" as const, peerKey: "iroh:a" };
    const operator = {
      kind: "member" as const,
      peerKey: "iroh:b",
      accountId: "acct-op",
      role: "operator" as const,
    };
    const viewer = { ...operator, role: "viewer" as const };
    expect(noxilIdTunnelRolePolicy(owner)).toBeUndefined();
    expect(noxilIdTunnelUser(owner)).toBeUndefined();
    expect(noxilIdTunnelUser(operator)).toBe("noxil-id:acct-op");
    expect(noxilIdTunnelRolePolicy(operator)).toBeUndefined();
    expect(noxilIdTunnelRolePolicy(viewer)).toBeUndefined();
  });

  it("authenticates listed members independently of their role label", async () => {
    const principal = {
      kind: "member" as const,
      peerKey: `iroh:${"ab".repeat(32)}`,
      accountId: "acct-guest",
      role: "unconfigured-role",
      authority: { clawId: "claw", rootPub: "root", listedSeq: 1 },
    };
    setNoxilIdTunnelPrincipalResolver(async () => principal);
    setNoxilIdTunnelPrincipalLookup(() => principal);
    expect(noxilIdTunnelRolePolicy(principal)).toBeUndefined();
    expect(await resolveNoxilIdTunnelPrincipal(principal.peerKey)).toEqual(principal);
    for (const authorize of [authorizeWsControlUiGatewayConnect, authorizeHttpGatewayConnect]) {
      expect(
        await authorize({
          auth: { mode: "token", token: "secret", allowTailscale: false },
          connectAuth: { token: "secret" },
          ingressAttribution: tunnelAttribution(principal.peerKey),
        }),
      ).toMatchObject({ ok: true });
    }
    expect(isNoxilIdTunnelPrincipalCurrent(principal)).toBe(true);
    await expect(prepareNoxilIdTunnelPrincipal(principal)).resolves.toBeUndefined();
  });

  it("retains opaque role labels in admitted device recovery records", async () => {
    const principal = {
      kind: "member",
      peerKey: `iroh:${"ab".repeat(32)}`,
      accountId: "acct-guest",
      role: "unconfigured-role",
      authority: { clawId: "claw", rootPub: "root", listedSeq: 1 },
    };
    expect(noxilIdRecoveryPrincipalSchema.parse(principal)).toEqual(principal);
    for (const role of ["", "Guest", "2guest", "a".repeat(65), "guest\n"]) {
      expect(noxilIdRecoveryPrincipalSchema.safeParse({ ...principal, role }).success).toBe(
        false,
      );
    }
    const claw = await linkedClaw();
    const peer = formatIrohEndpointKey(randomBytes(32));
    expect(
      await claw.authority.submit(
        await claw.sign({
          op: "add",
          account_id: "acct-guest",
          role: "unconfigured-role",
          peer_keys: [peer],
          invite_id: null,
        }),
        "tunnel",
      ),
    ).toMatchObject({ ok: true });
    const reloaded = createNoxilIdAuthority(claw.store);
    await reloaded.load();
    setNoxilIdTunnelPrincipalResolver((key) => reloaded.resolvePeer(key));
    setNoxilIdTunnelPrincipalLookup((key) => reloaded.currentPeer(key));
    expect(reloaded.currentPeer(peer)).toMatchObject({ kind: "member", role: "unconfigured-role" });
    expect(await resolveNoxilIdTunnelPrincipal(peer)).toMatchObject({ kind: "member" });
    const stored = noxilIdRecoveryPrincipalSchema.parse(reloaded.currentPeer(peer));
    expect(isNoxilIdTunnelPrincipalCurrent(stored)).toBe(true);
    await expect(prepareNoxilIdTunnelPrincipal(stored)).resolves.toBeUndefined();
  });

  it("authenticates admitted tunnel peers as trusted-proxy principals in token mode", async () => {
    const auth = { mode: "token" as const, token: "secret", allowTailscale: false };
    const owner = `iroh:${"1a".repeat(32)}`;
    const member = `iroh:${"1b".repeat(32)}`;
    // A tunnel whose authority is unavailable must not fall through to another door.
    expect(
      await authorizeHttpGatewayConnect({ auth, ingressAttribution: tunnelAttribution(owner) }),
    ).toMatchObject({ ok: false, reason: "noxil_id_not_admitted" });

    setNoxilIdTunnelPrincipalResolver(async (peerKey) =>
      peerKey === owner
        ? { kind: "owner", peerKey }
        : peerKey === member
          ? { kind: "member", peerKey, accountId: "acct-m", role: "viewer" }
          : undefined,
    );
    expect(
      await authorizeHttpGatewayConnect({ auth, ingressAttribution: tunnelAttribution(owner) }),
    ).toEqual({ ok: true, method: "trusted-proxy", noxilId: { kind: "owner", peerKey: owner } });
    expect(
      await authorizeHttpGatewayConnect({ auth, ingressAttribution: tunnelAttribution(member) }),
    ).toMatchObject({ ok: true, method: "trusted-proxy", user: "noxil-id:acct-m" });
    expect(
      await authorizeHttpGatewayConnect({
        auth,
        connectAuth: { token: "secret" },
        ingressAttribution: tunnelAttribution(`iroh:${"1c".repeat(32)}`),
      }),
    ).toEqual({ ok: false, reason: "noxil_id_not_admitted" });
    // Loopback token auth is untouched by the resolver.
    expect(
      await authorizeHttpGatewayConnect({
        auth,
        connectAuth: { token: "secret" },
        ingressAttribution: {
          kind: "direct-local",
          clientIp: "127.0.0.1",
          rateLimit: { subject: { key: "127.0.0.1" }, resetOnSuccess: true },
        },
      }),
    ).toEqual({ ok: true, method: "token" });
  });
});

it("retains the original signed listing across authority reload, not a later approval of the same peer", async () => {
  const claw = await linkedClaw();
  const peer = formatIrohEndpointKey(randomBytes(32));
  const add = () =>
    claw.sign({
      op: "add",
      account_id: "acct-durable",
      role: "operator",
      peer_keys: [peer],
      invite_id: null,
    });
  expect(await claw.authority.submit(await add(), "tunnel")).toMatchObject({ ok: true });
  const admitted = noxilIdRecoveryPrincipalSchema.parse(await claw.authority.resolvePeer(peer));
  const owner = noxilIdRecoveryPrincipalSchema.parse(await claw.authority.resolvePeer(claw.w1));
  const reloaded = createNoxilIdAuthority(claw.store);
  await reloaded.load();
  setNoxilIdTunnelPrincipalLookup((key) => reloaded.currentPeer(key));
  const serialized = JSON.stringify(admitted);
  expect(isNoxilIdTunnelPrincipalCurrent(JSON.parse(serialized))).toBe(true);
  expect(isNoxilIdTunnelPrincipalCurrent(owner)).toBe(true);
  const remove = await claw.sign({ op: "remove", account_id: "acct-durable" });
  expect(await claw.authority.submit(remove, "tunnel")).toMatchObject({ ok: true });
  expect(await claw.authority.submit(await add(), "tunnel")).toMatchObject({ ok: true });
  setNoxilIdTunnelPrincipalLookup((key) => claw.authority.currentPeer(key));
  expect(isNoxilIdTunnelPrincipalCurrent(admitted)).toBe(false);
  expect(isNoxilIdTunnelPrincipalCurrent(owner)).toBe(true);
});

it("does not use edited or deleted role labels as device authority", async () => {
  const principal = {
    kind: "member" as const,
    peerKey: "iroh:custom",
    accountId: "custom",
    role: "guest",
  };
  setNoxilIdTunnelPrincipalResolver(async () => principal);
  setNoxilIdTunnelPrincipalLookup(() => principal);
  const policy: GatewayOperatorRoleDefinition = {
    sessions: { others: "none" as const },
    agents: ["research"],
    scopes: ["operator.admin"],
  };
  setRuntimeConfigSnapshot({
    gateway: { roles: { definitions: { guest: policy, operator: policy } } },
  });
  expect(await resolveNoxilIdTunnelPrincipal(principal.peerKey)).toEqual(principal);
  expect(noxilIdTunnelRolePolicy(principal)).toBeUndefined();
  expect(noxilIdTunnelRolePolicy({ ...principal, role: "operator" })).toBeUndefined();
  expect(isNoxilIdTunnelPrincipalCurrent(principal)).toBe(true);
  setRuntimeConfigSnapshot({ gateway: { roles: { definitions: { operator: policy } } } });
  expect(await resolveNoxilIdTunnelPrincipal(principal.peerKey)).toEqual(principal);
  expect(isNoxilIdTunnelPrincipalCurrent(principal)).toBe(true);
});
