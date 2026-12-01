import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enConnectors = {
  connectors: {
    title: "Connectors",
    intro: "Link AI providers and the services your agent works with.",
    providersTitle: "AI providers",
    providersIntro: "Pick a provider and paste its key. Local providers run on this device and need no key.",
    connectorsTitle: "Connectors",
    connectorsIntro: "Pre-built links to the services Noxil can use. Each one has a short guided setup.",
    billing: "Keys stay on this device in your system key store. Usage is billed by each provider to your own account.",
    local: "Local, no key",
    noKey: "No key yet",
    keySaved: "Key saved",
    noKeyNeeded: "No key needed.",
    pasteKey: "Paste your {name} key",
    getKey: "Get a {name} key",
    save: "Save key",
    replaceKey: "Replace key",
    saving: "Saving…",
    test: "Test",
    testing: "Testing…",
    testOk: "Key works",
    testFailed: "Test failed: {error}",
    remove: "Remove",
    removeConfirm: "Remove the saved key for {provider}?",
    saved: "Key saved.",
    connected: "Connected",
    needsSetup: "Needs setup",
    notConnected: "Not connected",
    connect: "Connect",
    manage: "Manage",
    experimental: "Experimental",
    needsBackend: "This sign-in needs backend support that is not available yet.",
    refresh: "Recheck",
    error: "Something went wrong. {error}",
    offline: "Reconnect to the gateway to manage providers and connectors.",
  },
} satisfies TranslationMap;

export const registerConnectorsEnglish = Object.assign(
  () => Object.assign(en.connectors, enConnectors.connectors),
  { catalog: enConnectors },
);
