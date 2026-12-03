import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enElite = {
  elite: {
    title: "ELITE AI: smart model choice",
    intro: "Noxil picks the strongest model it can reach, using your own keys. If one fails or runs out of quota, it moves to the next. It never uses a Noxil account or costs Noxil anything.",
    toggle: "Use smart model choice",
    on: "ELITE AI is on",
    off: "ELITE AI is off. Noxil uses its normal cheapest-first order.",
    priority: "Your priority list",
    priorityHint: "Providers at the top are tried first. Anything not listed is tried after them, strongest first.",
    empty: "No providers in the list yet. Add one you have a key for.",
    add: "Add a provider",
    addChoose: "Choose a provider",
    addButton: "Add",
    up: "Move up",
    down: "Move down",
    remove: "Remove",
    removed: "Provider removed",
    removedHint: "This provider is no longer set up. Remove it from the list.",
    save: "Save",
    saving: "Saving",
    saved: "Saved.",
    unsaved: "You have changes that are not saved.",
    noProviders: "No providers are set up yet. Add a key under AI providers first.",
    loading: "Loading",
    loadError: "Could not load ELITE AI: {error}",
    saveError: "Could not save: {error}",
    offline: "Not connected to the gateway.",
    badReply: "The gateway sent an answer this screen does not understand.",
    retry: "Try again",
    keysNote: "ELITE AI: smart model choice, uses your own keys.",
  },
} satisfies TranslationMap;

export const registerEliteEnglish = Object.assign(
  () => Object.assign(en.elite, enElite.elite),
  { catalog: enElite },
);
