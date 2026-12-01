import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enMetering = {
  metering: {
    title: "Usage and cost",
    intro: "Requests and tokens per provider. Costs are approximate, worked out from list prices.",
    approx: "Approximate",
    requests: "Requests",
    inputTokens: "Input tokens",
    outputTokens: "Output tokens",
    cost: "Approx. cost",
    free: "Free",
    noPrice: "No price",
    partlyPriced: "{count} requests without a price are not counted.",
    provider: "Provider",
    model: "Model",
    empty: "No requests yet. Usage appears here after Noxil calls a provider.",
    note: "Noxil never bills you. Providers charge your own account. Numbers here are estimates, not invoices. Cached answers make no provider call and are not counted.",
    pricesDate: "List prices dated {date}. Prices change, so correct any row you know is different.",
    editPrice: "Correct price",
    priceTitle: "Price per 1M tokens (USD)",
    priceIn: "Input",
    priceOut: "Output",
    savePrice: "Save price",
    cancel: "Cancel",
    priceSaved: "Price saved.",
    refresh: "Refresh",
    reset: "Reset counters",
    resetConfirm: "Clear all usage counters? Your price corrections are kept.",
    resetDone: "Counters cleared.",
    adminOnly: "Your role cannot change prices or reset counters.",
    error: "Something went wrong. {error}",
    offline: "Reconnect to the gateway to see usage.",
  },
} satisfies TranslationMap;

export const registerMeteringEnglish = Object.assign(
  () => Object.assign(en.metering, enMetering.metering),
  { catalog: enMetering },
);
