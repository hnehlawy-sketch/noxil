import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";

export type IMessageAccountConfig = Omit<
  NonNullable<NonNullable<NoxilConfig["channels"]>["imessage"]>,
  "accounts" | "defaultAccount"
>;
