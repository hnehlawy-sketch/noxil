import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";

type SignalChannelConfig = Exclude<NonNullable<NoxilConfig["channels"]>["signal"], undefined>;

export type SignalAccountConfig = Omit<SignalChannelConfig, "accounts" | "defaultAccount">;

export type SignalTransportConfig = NonNullable<SignalChannelConfig["transport"]>;
