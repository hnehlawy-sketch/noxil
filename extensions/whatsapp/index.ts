import {
  defineBundledChannelEntry,
  loadBundledEntryExportSync,
} from "noxil/plugin-sdk/channel-entry-contract";
import type { NoxilPluginApi } from "noxil/plugin-sdk/channel-entry-contract";

function registerWhatsAppAgentTools(api: NoxilPluginApi): void {
  const registerTool = loadBundledEntryExportSync<(api: NoxilPluginApi) => void>(
    import.meta.url,
    {
      specifier: "./agent-tools-api.js",
      exportName: "registerWhatsAppAgentTools",
    },
  );
  registerTool(api);
}

export default defineBundledChannelEntry({
  id: "whatsapp",
  name: "WhatsApp",
  description: "WhatsApp channel plugin",
  importMetaUrl: import.meta.url,
  plugin: {
    specifier: "./channel-plugin-api.js",
    exportName: "whatsappPlugin",
  },
  runtime: {
    specifier: "./runtime-setter-api.js",
    exportName: "setWhatsAppRuntime",
  },
  registerFull: registerWhatsAppAgentTools,
});
