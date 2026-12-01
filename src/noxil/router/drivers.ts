import { LOCAL_DRIVERS, type NoxilCapability, type NoxilProviderRecord } from "./registry.js";

/**
 * Call drivers: one thin adapter per provider driver. Text chat is fully implemented;
 * image generation is implemented for openai-compatible endpoints; video/audio are
 * declared slots that return "not_implemented" until a provider driver lands.
 * All network calls use global fetch with an abort timeout. Keys come in resolved;
 * drivers never see the key manager.
 */

export type NoxilChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type NoxilDriverResult = {
  content: string;
  model: string;
  usage?: { promptTokens?: number; completionTokens?: number };
};

export class NoxilDriverError extends Error {
  readonly code: "network" | "http" | "auth" | "rate_limit" | "not_implemented" | "bad_response" | "timeout";
  readonly status?: number;
  constructor(code: NoxilDriverError["code"], message: string, status?: number) {
    super(message);
    this.code = code;
    if (status !== undefined) this.status = status;
  }
}

const DEFAULT_TIMEOUT_MS = 60_000;

async function postJson(url: string, body: unknown, headers: Record<string, string>, timeoutMs: number): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new NoxilDriverError("timeout", `request timed out after ${timeoutMs}ms`);
    throw new NoxilDriverError("network", `network error: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep null */ }
  if (!res.ok) {
    const msg = (json as { error?: { message?: string } } | null)?.error?.message ?? text.slice(0, 300) ?? res.statusText;
    const code = res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate_limit" : "http";
    throw new NoxilDriverError(code, `HTTP ${res.status}: ${msg}`, res.status);
  }
  if (json === null) throw new NoxilDriverError("bad_response", "response was not JSON");
  return json;
}

function authHeaders(provider: NoxilProviderRecord, apiKey: string | null): Record<string, string> {
  if (LOCAL_DRIVERS.includes(provider.driver)) return {};
  if (provider.driver === "anthropic") return { "x-api-key": apiKey ?? "", "anthropic-version": "2023-06-01" };
  return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
}

export async function chatComplete(
  provider: NoxilProviderRecord,
  apiKey: string | null,
  model: string,
  messages: readonly NoxilChatMessage[],
  opts?: { maxTokens?: number; timeoutMs?: number },
): Promise<NoxilDriverResult> {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const base = provider.baseUrl;
  if (provider.driver === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const rest = messages.filter((m) => m.role !== "system");
    const json = await postJson(
      `${base ?? "https://api.anthropic.com"}/v1/messages`,
      { model, max_tokens: opts?.maxTokens ?? 4096, ...(system ? { system } : {}), messages: rest },
      authHeaders(provider, apiKey),
      timeoutMs,
    );
    const blocks = (json as { content?: Array<{ type: string; text?: string }> }).content ?? [];
    const content = blocks.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
    if (!content) throw new NoxilDriverError("bad_response", "anthropic: no text content");
    const usage = (json as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
    return { content, model, usage: { promptTokens: usage?.input_tokens, completionTokens: usage?.output_tokens } };
  }
  if (provider.driver === "gemini") {
    if (!apiKey) throw new NoxilDriverError("auth", "gemini: API key required");
    const sys = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const contents = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] }));
    const json = await postJson(
      `${base ?? "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      { contents, ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}) },
      {},
      timeoutMs,
    );
    const parts = (json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates?.[0]?.content?.parts ?? [];
    const content = parts.map((p) => p.text ?? "").join("");
    if (!content) throw new NoxilDriverError("bad_response", "gemini: no text content");
    const usage = (json as { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number } }).usageMetadata;
    return { content, model, usage: { promptTokens: usage?.promptTokenCount, completionTokens: usage?.candidatesTokenCount } };
  }
  // openai-compatible + local drivers (ollama/lmstudio/llamacpp all serve /v1/chat/completions)
  const json = await postJson(
    `${base}/v1/chat/completions`,
    { model, messages, ...(opts?.maxTokens ? { max_tokens: opts.maxTokens } : {}) },
    authHeaders(provider, apiKey),
    timeoutMs,
  );
  const content = (json as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content) throw new NoxilDriverError("bad_response", "no message content");
  const usage = (json as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
  return { content, model: (json as { model?: string }).model ?? model, usage: { promptTokens: usage?.prompt_tokens, completionTokens: usage?.completion_tokens } };
}

export async function generateImage(
  provider: NoxilProviderRecord,
  apiKey: string | null,
  model: string,
  prompt: string,
  opts?: { size?: string; timeoutMs?: number },
): Promise<{ images: Array<{ b64?: string; url?: string }>; model: string }> {
  if (provider.driver === "anthropic" || provider.driver === "gemini") {
    throw new NoxilDriverError("not_implemented", `image generation not implemented for ${provider.driver} yet`);
  }
  const json = await postJson(
    `${provider.baseUrl}/v1/images/generations`,
    { model, prompt, ...(opts?.size ? { size: opts.size } : {}), response_format: "b64_json" },
    authHeaders(provider, apiKey),
    opts?.timeoutMs ?? 120_000,
  );
  const data = (json as { data?: Array<{ b64_json?: string; url?: string }> }).data ?? [];
  if (data.length === 0) throw new NoxilDriverError("bad_response", "no image data");
  return { images: data.map((d) => ({ ...(d.b64_json ? { b64: d.b64_json } : {}), ...(d.url ? { url: d.url } : {}) })), model };
}

/** Probe what a provider serves: models list where the driver has one. */
export async function listModels(provider: NoxilProviderRecord, apiKey: string | null, timeoutMs = 10_000): Promise<string[]> {
  if (provider.driver === "ollama") {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${provider.baseUrl}/api/tags`, { signal: ctrl.signal });
      if (!res.ok) throw new NoxilDriverError("http", `HTTP ${res.status}`, res.status);
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      return (json.models ?? []).map((m) => m.name ?? "").filter(Boolean);
    } catch (e) {
      if (e instanceof NoxilDriverError) throw e;
      if ((e as Error).name === "AbortError") throw new NoxilDriverError("timeout", "probe timed out");
      throw new NoxilDriverError("network", `network error: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  if (provider.driver === "gemini") {
    if (!apiKey) throw new NoxilDriverError("auth", "gemini: API key required");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${provider.baseUrl}/v1beta/models?key=${encodeURIComponent(apiKey)}`, { signal: ctrl.signal });
      if (!res.ok) throw new NoxilDriverError(res.status === 401 || res.status === 403 ? "auth" : "http", `HTTP ${res.status}`, res.status);
      const json = (await res.json()) as { models?: Array<{ name?: string }> };
      return (json.models ?? []).map((m) => (m.name ?? "").replace(/^models\//, "")).filter(Boolean);
    } catch (e) {
      if (e instanceof NoxilDriverError) throw e;
      if ((e as Error).name === "AbortError") throw new NoxilDriverError("timeout", "probe timed out");
      throw new NoxilDriverError("network", `network error: ${(e as Error).message}`);
    } finally {
      clearTimeout(timer);
    }
  }
  // openai-compatible + lmstudio + llamacpp: GET /v1/models
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${provider.baseUrl}/v1/models`, { headers: authHeaders(provider, apiKey), signal: ctrl.signal });
    if (!res.ok) throw new NoxilDriverError(res.status === 401 || res.status === 403 ? "auth" : "http", `HTTP ${res.status}`, res.status);
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    return (json.data ?? []).map((m) => m.id ?? "").filter(Boolean);
  } catch (e) {
    if (e instanceof NoxilDriverError) throw e;
    if ((e as Error).name === "AbortError") throw new NoxilDriverError("timeout", "probe timed out");
    throw new NoxilDriverError("network", `network error: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
}

export const LOCAL_PROBES: Array<{ driver: NoxilProviderRecord["driver"]; baseUrl: string }> = [
  { driver: "ollama", baseUrl: "http://127.0.0.1:11434" },
  { driver: "lmstudio", baseUrl: "http://127.0.0.1:1234" },
  { driver: "llamacpp", baseUrl: "http://127.0.0.1:8080" },
];

/** Scan localhost for running local model servers. Each probe is short; failures mean "not running". */
export async function detectLocalProviders(timeoutMs = 800): Promise<Array<{ driver: NoxilProviderRecord["driver"]; baseUrl: string; models: string[] }>> {
  const found: Array<{ driver: NoxilProviderRecord["driver"]; baseUrl: string; models: string[] }> = [];
  await Promise.all(LOCAL_PROBES.map(async (probe) => {
    try {
      const models = await listModels({ id: probe.driver, label: probe.driver, driver: probe.driver, baseUrl: probe.baseUrl, models: {}, costTier: 0, enabled: true, createdAt: 0, updatedAt: 0 }, null, timeoutMs);
      found.push({ ...probe, models });
    } catch { /* not running */ }
  }));
  return found;
}

export function capabilityOf(request: { capability?: NoxilCapability }): NoxilCapability {
  return request.capability ?? "text";
}

/** Embeddings: openai-compatible /v1/embeddings, ollama /api/embed. */
export async function embedTexts(
  provider: NoxilProviderRecord,
  apiKey: string | null,
  model: string,
  texts: readonly string[],
  timeoutMs = 60_000,
): Promise<number[][]> {
  if (texts.length === 0) return [];
  if (provider.driver === "ollama") {
    const json = await postJson(`${provider.baseUrl}/api/embed`, { model, input: [...texts] }, {}, timeoutMs) as { embeddings?: number[][] };
    if (!Array.isArray(json.embeddings) || json.embeddings.length !== texts.length) throw new NoxilDriverError("bad_response", "ollama: bad embeddings response");
    return json.embeddings;
  }
  if (provider.driver === "anthropic") throw new NoxilDriverError("not_implemented", "anthropic has no embeddings endpoint");
  if (provider.driver === "gemini") {
    if (!apiKey) throw new NoxilDriverError("auth", "gemini: API key required");
    const out: number[][] = [];
    for (const t of texts) {
      const json = await postJson(
        `${provider.baseUrl ?? "https://generativelanguage.googleapis.com"}/v1beta/models/${encodeURIComponent(model)}:embedContent?key=${encodeURIComponent(apiKey)}`,
        { content: { parts: [{ text: t }] } },
        {},
        timeoutMs,
      ) as { embedding?: { values?: number[] } };
      if (!Array.isArray(json.embedding?.values)) throw new NoxilDriverError("bad_response", "gemini: bad embedding response");
      out.push(json.embedding.values);
    }
    return out;
  }
  const json = await postJson(
    `${provider.baseUrl}/v1/embeddings`,
    { model, input: [...texts] },
    authHeaders(provider, apiKey),
    timeoutMs,
  ) as { data?: Array<{ embedding?: number[] }> };
  const data = json.data ?? [];
  if (data.length !== texts.length || data.some((d) => !Array.isArray(d.embedding))) throw new NoxilDriverError("bad_response", "bad embeddings response");
  return data.map((d) => d.embedding!);
}

/** Higgsfield generation provider (video/image). Base https://api.higgsfield.ai, Authorization header.
 *  Model-specific generation schemas ship in their OpenAPI; submissions return a request id to poll for status. */
export async function higgsfieldGenerate(
  apiKey: string,
  capability: "image" | "video",
  model: string,
  prompt: string,
): Promise<{ requestId: string; status: string }> {
  if (!prompt.trim()) throw new NoxilDriverError("bad_response", "prompt required");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(`https://api.higgsfield.ai/v1/${capability === "image" ? "image" : "video"}/generations`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, prompt }),
      signal: ctrl.signal,
    });
    if (res.status === 401 || res.status === 403) throw new NoxilDriverError("auth", "Higgsfield rejected the key", res.status);
    if (!res.ok) throw new NoxilDriverError("http", `Higgsfield HTTP ${res.status}`, res.status);
    const j = (await res.json()) as Record<string, unknown>;
    const requestId = typeof j.id === "string" ? j.id : (typeof j.request_id === "string" ? j.request_id : "");
    if (!requestId) throw new NoxilDriverError("bad_response", "no request id in Higgsfield response");
    return { requestId, status: typeof j.status === "string" ? j.status : "queued" };
  } finally {
    clearTimeout(timer);
  }
}
