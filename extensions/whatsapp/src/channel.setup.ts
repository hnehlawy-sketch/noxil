import type { ChannelPlugin } from "noxil/plugin-sdk/core";
import type { ResolvedWhatsAppAccount } from "./accounts.js";
import { createWhatsAppPluginBase } from "./shared.js";

export const whatsappSetupPlugin: ChannelPlugin<ResolvedWhatsAppAccount> =
  createWhatsAppPluginBase();
