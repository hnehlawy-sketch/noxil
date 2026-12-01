import type { NoxilConfig } from "../../config/types.noxil.js";

export function fixedStoreOwnershipConfig(storePath: string, owned = true): NoxilConfig {
  return {
    session: { scope: "global", store: storePath },
    agents: {
      ownership: "explicit",
      ...(owned ? { defaults: { sessionStore: { agentId: "ops" } } } : {}),
      entries: { ops: {}, research: {} },
    },
  };
}
