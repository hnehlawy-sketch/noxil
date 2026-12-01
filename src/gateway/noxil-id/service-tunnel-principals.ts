import { isIrohEndpointKey } from "../../../packages/noxil-id-protocol/src/index.js";
import type { NoxilIdAuthority } from "./authority.js";
import { clawOriginOfRecord, setNoxilIdClawOriginResolver } from "./claw-origin.js";
import { setNoxilIdOwnerAccountResolver } from "./owner-account.js";
import {
  setNoxilIdTunnelPrincipalLookup,
  setNoxilIdMemberAccountLookup,
  setNoxilIdNodeDescriptionLookup,
  setNoxilIdTunnelActivityRecorder,
  setNoxilIdTunnelPrincipalResolver,
} from "./tunnel-principal.js";

/** Publishes local device authority independently of relay or Discovery availability. */
export function createTunnelPrincipalPublisher(params: {
  authority: () => Promise<NoxilIdAuthority>;
  current: () => NoxilIdAuthority | undefined;
  enabled: () => boolean;
  warn: (message: string) => void;
}) {
  return {
    publish(): void {
      if (!params.enabled()) {
        return;
      }
      setNoxilIdMemberAccountLookup(
        (accountId) =>
          params.enabled() &&
          Object.hasOwn(params.current()?.current()?.authority?.members ?? {}, accountId),
      );
      setNoxilIdTunnelPrincipalResolver(async (peerKey) => {
        const owner = await params.authority();
        if (!params.enabled()) {
          return undefined;
        }
        const principal = await owner.resolvePeer(peerKey);
        if (principal) {
          void owner
            .recordSeen(peerKey)
            .catch((error: unknown) =>
              params.warn(`noxil-id: could not record device activity: ${String(error)}`),
            );
        }
        return principal;
      });
      setNoxilIdTunnelPrincipalLookup(
        (peerKey) => (params.enabled() ? params.current()?.currentPeer(peerKey) : undefined),
        async () => {
          if (params.enabled()) {
            await params.authority();
          }
        },
      );
      setNoxilIdNodeDescriptionLookup((peerKey) =>
        params.enabled() && isIrohEndpointKey(peerKey)
          ? params.current()?.current()?.authority?.nodes[peerKey]?.description
          : undefined,
      );
      setNoxilIdTunnelActivityRecorder((peerKey) => {
        if (params.enabled()) {
          void params
            .current()
            ?.recordSeen(peerKey)
            .catch((error: unknown) =>
              params.warn(`noxil-id: could not record device activity: ${String(error)}`),
            );
        }
      });
      setNoxilIdClawOriginResolver(() =>
        params.enabled() ? clawOriginOfRecord(params.current()?.current()) : undefined,
      );
      setNoxilIdOwnerAccountResolver(() =>
        params.enabled()
          ? (params.current()?.current()?.discovery.owner_account_id ?? undefined)
          : undefined,
      );
    },
    stop(): void {
      setNoxilIdMemberAccountLookup(undefined);
      setNoxilIdNodeDescriptionLookup(undefined);
      setNoxilIdTunnelActivityRecorder(undefined);
      setNoxilIdTunnelPrincipalResolver(undefined);
      setNoxilIdTunnelPrincipalLookup(undefined);
      setNoxilIdClawOriginResolver(undefined);
      setNoxilIdOwnerAccountResolver(undefined);
    },
  };
}
