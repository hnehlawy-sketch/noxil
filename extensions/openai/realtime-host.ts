// Full registration composes the same host operations supplied to a cold capability catalog.
import { resolveAgentDir } from "noxil/plugin-sdk/agent-scope-runtime";
import { formatErrorMessage } from "noxil/plugin-sdk/error-runtime";
import type { PluginCapabilityCatalogHostContext } from "noxil/plugin-sdk/plugin-entry";
import {
  isProviderAuthProfileConfigured,
  isProviderAuthProfileConfiguredAsync,
  resolveProviderAuthProfileApiKey,
} from "noxil/plugin-sdk/provider-auth";
import {
  createProviderHttpError,
  readProviderJsonResponse,
  readProviderTextResponse,
  resolveProviderRequestHeaders,
} from "noxil/plugin-sdk/provider-http";
import {
  captureWsEventAsync,
  createDebugProxyWebSocketAgent,
  resolveDebugProxySettings,
} from "noxil/plugin-sdk/proxy-capture";
import { createRealtimeTranscriptionWebSocketSession } from "noxil/plugin-sdk/realtime-transcription-session";
import { warn } from "noxil/plugin-sdk/runtime-env";
import { redactSensitiveText } from "noxil/plugin-sdk/security-runtime";
import { fetchWithSsrFGuard } from "noxil/plugin-sdk/ssrf-runtime";

export const openAIRealtimeHost = {
  resolveAgentDir,
  // Retained for public synchronous SDK calls through 2026-12-31.
  isProviderAuthProfileConfigured,
  isProviderAuthProfileConfiguredAsync,
  resolveProviderAuthProfileApiKey,
  resolveProviderRequestHeaders,
  createRealtimeTranscriptionWebSocketSession,
  captureWsEventAsync,
  createDebugProxyWebSocketAgent,
  resolveDebugProxySettings,
  fetchWithSsrFGuard,
  createProviderHttpError,
  readProviderJsonResponse,
  readProviderTextResponse,
  formatErrorMessage,
  warn,
  redactSensitiveText,
} satisfies Omit<
  PluginCapabilityCatalogHostContext,
  | "isProviderApiKeyConfigured"
  | "isProviderApiKeyConfiguredAsync"
  | "resolveApiKeyForProvider"
  | "captureWsEvent"
>;

export type OpenAIRealtimeHost = typeof openAIRealtimeHost;
