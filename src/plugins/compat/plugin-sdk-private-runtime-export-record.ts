import type { PluginCompatRecord } from "./types.js";

/**
 * JavaScript-only SDK facades are not typed contracts, but published plugins link these names;
 * the contract test asserts each surface stays exported from its packaged subpath.
 */
export const PLUGIN_SDK_PRIVATE_RUNTIME_EXPORT_COMPAT_RECORD = {
  code: "plugin-sdk-private-runtime-shipped-exports",
  status: "deprecated",
  owner: "sdk",
  deprecated: "2026-10-15",
  warningStarts: "2026-10-15",
  removeAfter: "2027-01-15",
  replacement:
    "Import the helper from a typed public SDK subpath that exports it, or keep a plugin-local copy; these JavaScript-only runtime facades are not a typed third-party contract",
  docsPath: "/plugins/sdk-migration/compatibility-policy#private-runtime-facade-exports",
  surfaces: [
    "noxil/plugin-sdk/acp-runtime.getAcpRuntimeBackend",
    "noxil/plugin-sdk/approval-reaction-runtime.readApprovalReactionDeliveryMetadata",
    "noxil/plugin-sdk/fetch-runtime.hasEnvHttpProxyConfigured",
    "noxil/plugin-sdk/image-generation-core.resolveAgentModelPrimaryValue",
    "noxil/plugin-sdk/image-generation-core.resolveApiKeyForProvider",
    "noxil/plugin-sdk/memory-core-host-engine-embeddings.fetchRemoteEmbeddingVectors",
    "noxil/plugin-sdk/memory-core-host-engine-embeddings.listMemoryEmbeddingProviders",
    "noxil/plugin-sdk/memory-core-host-engine-storage.chunkMarkdown",
    "noxil/plugin-sdk/memory-core-host-engine-storage.ensureDir",
    "noxil/plugin-sdk/memory-core-host-runtime-files.listMemoryFiles",
    "noxil/plugin-sdk/memory-core-host-runtime-files.normalizeExtraMemoryPaths",
    "noxil/plugin-sdk/poll-runtime.resolvePollMaxSelections",
    "noxil/plugin-sdk/provider-stream.createOpenRouterSystemCacheWrapper",
    "noxil/plugin-sdk/provider-stream.resolveMoonshotThinkingType",
    "noxil/plugin-sdk/provider-web-fetch.enablePluginInConfig",
    "noxil/plugin-sdk/provider-web-fetch.jsonResult",
    "noxil/plugin-sdk/provider-web-fetch.withTrustedWebToolsEndpoint",
    "noxil/plugin-sdk/provider-web-fetch.wrapExternalContent",
    "noxil/plugin-sdk/provider-web-fetch.wrapWebContent",
    "noxil/plugin-sdk/provider-web-search.DEFAULT_TIMEOUT_SECONDS",
    "noxil/plugin-sdk/provider-web-search.markdownToText",
    "noxil/plugin-sdk/provider-web-search.setScopedCredentialValue",
    "noxil/plugin-sdk/provider-web-search.setTopLevelCredentialValue",
    "noxil/plugin-sdk/retry-runtime.createRateLimitRetryRunner",
    "noxil/plugin-sdk/speech.readResponseTextLimited",
    "noxil/plugin-sdk/speech.truncateErrorDetail",
    "noxil/plugin-sdk/thread-bindings-runtime.resolveThreadBindingConversationIdFromBindingId",
    "noxil/plugin-sdk/thread-bindings-runtime.resolveThreadBindingFarewellText",
    "noxil/plugin-sdk/thread-bindings-runtime.resolveThreadBindingLifecycle",
  ],
  diagnostics: [
    "TypeScript @deprecated annotations and the private runtime shipped-export contract test",
  ],
} as const satisfies PluginCompatRecord;
