import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enVoice = {
  voiceSettings: {
    title: "Voice",
    intro: "Choose how Noxil speaks and see your meeting transcripts. Talking to Noxil by voice happens in the chat.",
    speech: "Spoken replies",
    speechOn: "Noxil reads replies aloud",
    speechOff: "Spoken replies are off",
    provider: "Voice provider",
    configured: "ready",
    notConfigured: "needs setup",
    noProviders: "No voice providers are available on this device.",
    meetings: "Meeting transcripts",
    meetingsEmpty: "No transcripts yet",
    meetingsEmptyHint: "Transcripts from connected meeting tools appear here.",
    utterances: "{count} lines",
    live: "Live",
    noSummary: "No summary yet",
    refresh: "Refresh",
    loading: "Loading",
    error: "Could not load: {error}",
    saveError: "Could not save: {error}",
  },
} satisfies TranslationMap;

export const registerVoiceEnglish = Object.assign(
  () => Object.assign(en.voiceSettings, enVoice.voiceSettings),
  { catalog: enVoice },
);
