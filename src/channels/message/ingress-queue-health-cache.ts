import { resolveGlobalMap } from "../../shared/global-singleton.js";
import {
  registerNoxilStateDatabaseAsyncResource,
  registerNoxilStatePathCacheInvalidation,
} from "../../state/noxil-state-db-cache.js";
import type { NoxilStateWorkerContext } from "../../state/noxil-state-worker-context.types.js";
import type {
  ChannelIngressFailedHealth,
  ChannelIngressPressureSnapshot,
} from "./ingress-queue-read-contract.js";

type HealthCache = {
  path: string;
  failed?: ChannelIngressFailedHealth[];
  pressure?: ChannelIngressPressureSnapshot & { readAtMs: number };
};

const caches = resolveGlobalMap<string, HealthCache>(
  Symbol.for("noxil.channelIngressHealth"),
  "close-and-restart",
);

registerNoxilStateDatabaseAsyncResource({
  async close() {
    caches.clear();
  },
});

registerNoxilStatePathCacheInvalidation(caches);

export function channelIngressHealthCache(context: NoxilStateWorkerContext): HealthCache {
  const { coordinationKey, identity } = context.admission;
  let cache = caches.get(coordinationKey);
  if (!cache) {
    cache = { path: identity.canonicalPath };
    caches.set(coordinationKey, cache);
  }
  return cache;
}

/** A settling queue mutation retires even a snapshot whose read is still in flight. */
export function invalidateChannelIngressHealth(context: NoxilStateWorkerContext): void {
  caches.delete(context.admission.coordinationKey);
}
