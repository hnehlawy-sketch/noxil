// Focused runtime contract for memory plugin config/state/helpers.

export type { AnyAgentTool } from "./host/noxil-runtime-agent.js";
export { resolveCronStyleNow } from "./host/noxil-runtime-agent.js";
export { DEFAULT_AGENT_COMPACTION_RESERVE_TOKENS_FLOOR } from "./host/noxil-runtime-agent.js";
export { resolveDefaultAgentId, resolveSessionAgentId } from "./host/noxil-runtime-agent.js";
export { resolveMemorySearchConfig } from "./host/noxil-runtime-agent.js";
export {
  asToolParamsRecord,
  jsonResult,
  readNumberParam,
  readStringParam,
} from "./host/noxil-runtime-agent.js";
export { SILENT_REPLY_TOKEN } from "./host/noxil-runtime-session.js";
export { parseNonNegativeByteSize } from "./host/noxil-runtime-config.js";
export { getRuntimeConfig } from "./host/noxil-runtime-session.js";
export { resolveStateDir } from "./host/noxil-runtime-config.js";
export { resolveSessionTranscriptsDirForAgent } from "./host/noxil-runtime-config.js";
export { emptyPluginConfigSchema } from "./host/noxil-runtime-memory.js";
export {
  buildActiveMemoryPromptSection,
  getMemoryCapabilityRegistration,
  listActiveMemoryPublicArtifacts,
} from "./host/noxil-runtime-memory.js";
export { parseAgentSessionKey } from "./host/noxil-runtime-agent.js";
export type { NoxilConfig } from "./host/noxil-runtime-config.js";
export type { MemoryCitationsMode } from "./host/noxil-runtime-config.js";
export type {
  MemoryFlushPlan,
  MemoryFlushPlanResolver,
  MemoryPluginCapability,
  MemoryPluginPublicArtifact,
  MemoryPluginPublicArtifactsProvider,
  MemoryPluginRuntime,
  MemoryPromptSectionBuilder,
} from "./host/noxil-runtime-memory.js";
export type { NoxilPluginApi } from "./host/noxil-runtime-memory.js";
