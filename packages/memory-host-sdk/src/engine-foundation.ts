// Real workspace contract for memory engine foundation concerns.

export {
  resolveAgentContextLimits,
  resolveAgentDir,
  resolveAgentWorkspaceDir,
  resolveDefaultAgentId,
  resolveSessionAgentId,
} from "./host/noxil-runtime-agent.js";
export {
  resolveMemorySearchConfig,
  resolveMemorySearchSyncConfig,
  type ResolvedMemorySearchConfig,
  type ResolvedMemorySearchSyncConfig,
} from "./host/noxil-runtime-agent.js";
export { parseDurationMs } from "./host/noxil-runtime-config.js";
export { resolveStateDir } from "./host/noxil-runtime-config.js";
export { resolveSessionTranscriptsDirForAgent } from "./host/noxil-runtime-config.js";
export {
  hasConfiguredSecretInput,
  normalizeResolvedSecretInputString,
} from "./host/noxil-runtime-config.js";
export { root } from "./host/noxil-runtime-io.js";
export { isPathInside } from "./host/fs-utils.js";
export { createSubsystemLogger } from "./host/noxil-runtime-io.js";
export { detectMime } from "./host/noxil-runtime-io.js";
export { resolveGlobalSingleton } from "./host/noxil-runtime-io.js";
export { onSessionTranscriptUpdate } from "./host/noxil-runtime-session.js";
export { splitShellArgs } from "./host/noxil-runtime-io.js";
export { runTasksWithConcurrency } from "./host/noxil-runtime-io.js";
export {
  shortenHomeInString,
  shortenHomePath,
  resolveUserPath,
  truncateUtf16Safe,
} from "./host/noxil-runtime-io.js";
export type { NoxilConfig } from "./host/noxil-runtime-config.js";
export type { SecretInput } from "./host/noxil-runtime-config.js";
export type { MemoryCitationsMode } from "./host/noxil-runtime-config.js";
export type { MemorySearchConfig } from "./host/noxil-runtime-config.js";
