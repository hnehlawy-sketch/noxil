import type { NoxilConfig } from "noxil/plugin-sdk/config-contracts";

export type WhatsAppAccountConfig = NonNullable<
  NonNullable<NonNullable<NoxilConfig["channels"]>["whatsapp"]>["accounts"]
>[string];
