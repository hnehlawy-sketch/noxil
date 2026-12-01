import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";

export function resolveZalouserDmSessionScope(config: NoxilConfig) {
  const configured = config.session?.dmScope;
  return configured === "main" || !configured ? "per-channel-peer" : configured;
}
