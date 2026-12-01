import type { SkillsState } from "../../lib/skills/index.ts";

export function createSkillsData(): Omit<SkillsState, "client" | "connected" | "runtimeConfig"> {
  return {
    skillsAgentId: null,
    skillsAgentRevision: 0,
    skillsLoading: false,
    skillsReport: null,
    skillsError: null,
    skillOperation: null,
    skillEdits: {},
    skillMessages: {},
    noxhubSearchResults: null,
    noxhubDetail: null,
    noxhubDetailRef: null,
    noxhubDetailError: null,
    noxhubInstallMessage: null,
    noxhubVerdicts: {},
    noxhubVerdictsError: null,
    skillCardContents: {},
    skillCardContentKeys: {},
    skillCardReads: {},
    skillsRead: null,
    noxhubVerdictsRead: null,
    skillCardErrors: {},
    noxhubIconUrls: {},
  };
}
