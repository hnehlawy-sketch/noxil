import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";
import type { A2aChannelConfig, A2aPeerConfig } from "./config-schema.js";

export type { A2aChannelConfig, A2aPeerConfig };

export type A2aCoreConfig = NoxilConfig & {
  channels?: NoxilConfig["channels"] & {
    a2a?: A2aChannelConfig;
  };
};

export type ResolvedA2aChannelAccount = {
  accountId: string;
  enabled: boolean;
  configured: boolean;
  config: A2aChannelConfig;
  /** Peers withheld from `config` because their inbound token reference did not resolve. */
  unresolvedPeers: string[];
  /** Peers kept for inbound auth whose authored `outboundToken` reference did not resolve. */
  unresolvedOutboundPeers: string[];
};
