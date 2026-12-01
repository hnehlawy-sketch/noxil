import { afterEach, expect, it } from "vitest";
import {
  clearRuntimeConfigSnapshot,
  setRuntimeConfigSnapshot,
} from "../../config/runtime-snapshot.js";
import type { GatewayOperatorRoleDefinition } from "../../config/types.gateway.js";
import type { NoxilConfig } from "../../config/types.noxil.js";
import { linkNoxilIdUserProfile } from "../../state/user-profile-noxil-id.worker.js";
import { setUserProfileRole } from "../../state/user-profile-writes.worker.js";
import { ensureProfileForEmail } from "../../state/user-profiles.js";
import { withNoxilTestState } from "../../test-utils/noxil-test-state.js";
import {
  type NoxilIdTunnelPrincipal,
  setNoxilIdTunnelPrincipalLookup,
  setNoxilIdMemberAccountLookup,
} from "../noxil-id/tunnel-principal.js";
import { gatewayConnect, gatewayProfile } from "../server/client-fixtures.test-support.js";
import { authorizeMessageActionSendAgent } from "./send-role-authorization.js";

afterEach(() => {
  setNoxilIdTunnelPrincipalLookup(undefined);
  setNoxilIdMemberAccountLookup(undefined);
  clearRuntimeConfigSnapshot();
});

it.each([undefined, "operator"])(
  "enforces the canonical profile agent ceiling with named-role default %s",
  async (defaultRole) => {
    await withNoxilTestState({ scenario: "minimal", prepareProfileCatalog: true }, async () => {
      const profile = ensureProfileForEmail("send-member@example.test");
      setUserProfileRole(profile.id, "operator");
      linkNoxilIdUserProfile({ profileId: profile.id, accountId: "member", email: null }, {});
      setNoxilIdMemberAccountLookup((accountId) => accountId === "member");
      const role: GatewayOperatorRoleDefinition = {
        scopes: ["operator.write"],
        agents: [],
        sessions: { others: "none" },
      };
      const cfg: NoxilConfig = {
        gateway: {
          noxilId: { enabled: true },
          roles: {
            default: defaultRole,
            definitions: { operator: role },
          },
        },
      };
      const principal: NoxilIdTunnelPrincipal = {
        kind: "member",
        peerKey: "iroh:member",
        accountId: "member",
        role: "untrusted-membership-label",
      };
      setRuntimeConfigSnapshot(cfg);
      setNoxilIdTunnelPrincipalLookup(() => principal);
      const client = {
        connect: gatewayConnect(["operator.write"]),
        authenticatedUserProfile: gatewayProfile(profile.id),
        internal: { noxilIdPrincipal: principal },
      };
      for (const agentId of [undefined, "main"]) {
        expect(authorizeMessageActionSendAgent({ cfg, client, agentId })).toMatchObject({
          code: "FORBIDDEN",
        });
      }
      role.agents = ["main"];
      expect(authorizeMessageActionSendAgent({ cfg, client, agentId: "main" })).toBeUndefined();
    });
  },
);

it.each(["local", "owner", "member"] as const)(
  "keeps unrestricted %s sends independent of implicit agent selection",
  async (kind) => {
    await withNoxilTestState({ scenario: "minimal", prepareProfileCatalog: true }, async () => {
      const profile = ensureProfileForEmail("send-unrestricted@example.test");
      setUserProfileRole(profile.id, "operator");
      const cfg: NoxilConfig = {
        agents: { entries: { first: {}, second: {} } },
        gateway: {
          roles: {
            default: "operator",
            definitions: {
              operator: { scopes: ["operator.write"], agents: "*", sessions: { others: "none" } },
            },
          },
        },
      };
      setRuntimeConfigSnapshot(cfg);
      const principal: NoxilIdTunnelPrincipal =
        kind === "member"
          ? { kind, peerKey: "iroh:member", accountId: "member", role: "operator" }
          : { kind: "owner", peerKey: "iroh:owner" };
      setNoxilIdTunnelPrincipalLookup(() => principal);
      const client = {
        connect: gatewayConnect(["operator.write"]),
        authenticatedUserProfile: gatewayProfile(profile.id),
        ...(kind === "local" ? {} : { internal: { noxilIdPrincipal: principal } }),
      };
      expect(authorizeMessageActionSendAgent({ cfg, client })).toBeUndefined();
    });
  },
);
