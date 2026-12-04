import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enOverview = {
  overviewPage: {
    title: "Overview",
    intro: "Live numbers from your gateway. Nothing here is sample data.",
    refresh: "Refresh",
    gateway: "Gateway",
    gatewayUp: "Running",
    gatewayDown: "Not reachable",
    gatewayDownBody: "Noxil cannot reach the gateway. The numbers below are unavailable until it is back.",
    retry: "Try again",
    requests: "Requests",
    tokens: "Tokens",
    cost: "Approx. cost",
    costNone: "No price yet",
    free: "Free",
    providers: "{count} providers used",
    system: "This device",
    version: "Node {version}",
    uptime: "Up {value}",
    memory: "{free} free of {total}",
    disk: "{free} free of {total}",
    activity: "Recent activity",
    activityEmpty: "Nothing yet today",
    activityEmptyHint: "Usage appears here after Noxil calls a provider.",
    activityTotals: "{requests} requests so far, {tokens} tokens.",
    error: "Could not load: {error}",
    noticeLegacyCopy: "We copied your old OpenClaw data. The original is still there.",
    noticeDismiss: "Got it",
  },
} satisfies TranslationMap;

export const registerOverviewEnglish = Object.assign(
  () => Object.assign(en.overviewPage, enOverview.overviewPage),
  { catalog: enOverview },
);
