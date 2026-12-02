import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enFallbacks = {
  fallbacks: {
    title: "Model backup order",
    intro: "Pick the model an agent uses first, then the models it tries, in order, if that one fails.",
    agent: "Agent",
    primary: "First choice",
    primaryNone: "Not set",
    backups: "Backups, in order",
    noBackups: "No backups yet. If the first choice fails, the agent stops with an error.",
    add: "Add a backup",
    addChoose: "Choose a model",
    addButton: "Add",
    up: "Move up",
    down: "Move down",
    remove: "Remove",
    save: "Save order",
    saving: "Saving",
    saved: "Saved.",
    unsaved: "You have changes that are not saved.",
    testNote: "This sends a tiny test request to each model. It uses your own provider keys and can use a little quota or cost a little.",
    test: "Test these models",
    testing: "Testing",
    testHint: "Test checks the saved order. Save first if you changed it.",
    ok: "Works ({ms} ms)",
    failed: "Failed: {error}",
    loading: "Loading",
    loadError: "Could not load the backup order: {error}",
    saveError: "Could not save: {error}",
    testError: "Could not run the test: {error}",
    offline: "Not connected to the gateway.",
    noModels: "No models are available yet. Add a provider key first.",
    badReply: "The gateway sent an answer this screen does not understand.",
    retry: "Try again",
  },
} satisfies TranslationMap;

export const registerFallbacksEnglish = Object.assign(
  () => Object.assign(en.fallbacks, enFallbacks.fallbacks),
  { catalog: enFallbacks },
);
