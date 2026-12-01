// Packed Plugin Sdk Type Smoke script supports Noxil repository automation.
import { defineToolPlugin } from "noxil/plugin-sdk/tool-plugin";
import "./packed-plugin-sdk-setup-consumer.js";
type PublicPluginSdkModules = [
  typeof import("noxil/plugin-sdk/core"),
  typeof import("noxil/plugin-sdk/channel-entry-contract"),
  typeof import("noxil/plugin-sdk/config-contracts"),
  typeof import("noxil/plugin-sdk/plugin-entry"),
  typeof import("noxil/plugin-sdk/runtime-env"),
  typeof import("noxil/plugin-sdk/tool-plugin"),
];

const resolvedModules = null as unknown as PublicPluginSdkModules;
void resolvedModules;
void defineToolPlugin;
