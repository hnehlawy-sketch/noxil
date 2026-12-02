import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enBrowserAgent = {
  browserAgent: {
    title: "Browser",
    intro: "The browser agent works in a real browser on this device. Here you can check that it is ready and look at its screen.",
    payNote: "The browser agent can click and type on your behalf. Watch any payment step yourself.",
    status: "Status",
    ready: "Ready",
    notConfigured: "Not set up on this device",
    notConfiguredBody: "No browser provider is configured, so the agent cannot open pages yet.",
    unavailable: "Not available right now",
    provider: "Provider: {name}",
    checking: "Checking",
    recheck: "Check again",
    screen: "Screen",
    snapshot: "Take a snapshot",
    snapshotting: "Taking a snapshot",
    idle: "No snapshot yet. Take one to see what the browser shows.",
    captured: "Captured {time}",
    stale: "The browser changed since the last check. Check again, then retake the snapshot.",
    failed: "Could not take the snapshot: {error}",
    error: "Could not check the browser: {error}",
    alt: "Current browser screen",
  },
} satisfies TranslationMap;

export const registerBrowserAgentEnglish = Object.assign(
  () => Object.assign(en.browserAgent, enBrowserAgent.browserAgent),
  { catalog: enBrowserAgent },
);
