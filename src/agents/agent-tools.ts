import { warnPluginSdkDeprecation } from "../plugins/sdk-deprecation.js";
import { assembleNoxilCodingTools } from "./agent-tools.assembly.js";
import type { PluginCodingToolsOptions } from "./agent-tools.options.js";
import { prepareCodingToolAssembly } from "./agent-tools.preparation-sync.js";
import type { AnyAgentTool } from "./agent-tools.types.js";
import { withLegacySessionCapabilityRead } from "./subagents/spawn/subagent-session-store-legacy.js";

export {
  createNoxilCodingToolsAsync,
  createNoxilCodingToolsInternalAsync,
} from "./agent-tools.async.js";

/** @deprecated Use createNoxilCodingToolsInternalAsync for runtime construction. */
export function createNoxilCodingToolsInternal(
  ...args: Parameters<typeof assembleNoxilCodingTools>
): AnyAgentTool[] {
  return withLegacySessionCapabilityRead(() =>
    prepareCodingToolAssembly(assembleNoxilCodingTools(...args)),
  );
}

/** @deprecated Use createNoxilCodingToolsAsync to prepare policy through the worker. Supported through 2026-12-31. Removal in the first January 2027 stable release. */
export function createNoxilCodingTools(options?: PluginCodingToolsOptions): AnyAgentTool[] {
  warnPluginSdkDeprecation({
    family: "tool-surface",
    method: "createNoxilCodingTools",
    replacement: "await createNoxilCodingToolsAsync()",
  });
  return createNoxilCodingToolsInternal({
    ...options,
    unverifiedExecutionPolicy: true,
    readDelegationConfig: undefined,
  });
}
