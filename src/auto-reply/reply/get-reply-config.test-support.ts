import type { NoxilConfig } from "../../config/types.noxil.js";

export function createReplyAgentDefaults(workspace: string) {
  return {
    workspace,
    skipBootstrap: true,
    model: { primary: "mock-openai/gpt-5.6-luna" },
    models: { "mock-openai/gpt-5.6-luna": { agentRuntime: { id: "noxil" as const } } },
  };
}

export function withVerboseDefault(config: NoxilConfig) {
  return { ...config, agents: { defaults: { verboseDefault: "on" as const } } };
}
