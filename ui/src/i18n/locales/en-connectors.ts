import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enConnectors = {
  connectors: {
    title: "Connectors",
    intro: "Link the services your agent can work with. Checks run on this device and never contact the service.",
    keysTitle: "API keys",
    keysIntro:
      "Keys stay on this device in your system key store. Usage is billed by each provider to your own account.",
    ready: "Ready",
    needsSetup: "Needs setup",
    unknown: "Not checked",
    setup: "Setup",
    kindLabel: "Type",
    none: "No connectors are shipped in this build.",
    loading: "Loading…",
    refresh: "Recheck",
    keyNone: "No keys saved yet.",
    provider: "Provider",
    providerPlaceholder: "e.g. openai, anthropic, github",
    secret: "Key",
    secretPlaceholder: "Paste the key",
    save: "Save key",
    saving: "Saving…",
    test: "Test",
    testing: "Testing…",
    testOk: "Key works",
    testFailed: "Test failed: {error}",
    remove: "Remove",
    removeConfirm: "Remove the key for {provider}?",
    saved: "Key saved.",
    invalidProvider: "Use lowercase letters, digits, dots, dashes or underscores (max 64).",
    error: "Something went wrong. {error}",
    offline: "Reconnect to the gateway to manage connectors.",
  },
} satisfies TranslationMap;

export const registerConnectorsEnglish = Object.assign(
  () => Object.assign(en.connectors, enConnectors.connectors),
  { catalog: enConnectors },
);
