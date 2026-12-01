// WhatsApp agent tool facade keeps the bundled entrypoint light during discovery.
import type { NoxilPluginApi } from "noxil/plugin-sdk/core";
import { registerWhatsAppCallTool } from "./src/agent-tools-call.js";
import { registerWhatsAppLoginTool } from "./src/agent-tools-login.js";

export function registerWhatsAppAgentTools(api: NoxilPluginApi): void {
  registerWhatsAppCallTool(api);
  registerWhatsAppLoginTool(api);
}
