import { mergeCatalog } from "../lib/merge-catalog.ts";
import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const catalog = {
  chat: {
    welcome: {
      recentSessions: "Recent sessions",
      heroTitleLead: "What should we work",
      heroTitleAccent: "on?",
      heroLede: "Your private AI assistant. Fast, on your device, with your own keys.",
      suggestions: {
        whatCanYouDo: en.chat.welcome.suggestions.whatCanYouDo,
        summarizeRecentSessions: "Summarize my recent sessions",
        configureChannel: "Help me configure a channel",
        checkSystemHealth: "Check system health",
        exploreNoxil: "Tour Noxil’s code and docs",
        investigateInSandbox: "Investigate an issue in a sandbox",
        openDraftPullRequest: "Fix a bug and open a draft PR",
      },
    },
  },
} satisfies TranslationMap;

export const registerChatWelcomeEnglish = Object.assign(() => mergeCatalog(en, catalog), {
  catalog,
});
