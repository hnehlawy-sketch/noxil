import type { NoxilCapability, NoxilProviderDriver } from "./registry.js";

/** Pick-from-catalog provider presets (46605062, expanded 46649445): the ~30 most popular hosted providers
 *  (grounded against 2026 provider comparison lists) + local engines. Users never type a URL; the only
 *  field they fill is the key — except the explicit "custom" escape hatch (user decision 46649445). */
export type NoxilProviderPreset = {
  id: string;
  label: string;
  driver: NoxilProviderDriver;
  baseUrl?: string;
  keyProvider: string;
  capabilities: NoxilCapability[];
  local?: boolean;
  note?: string;
};

export const NOXIL_PROVIDER_PRESETS: readonly NoxilProviderPreset[] = [
  { id: "openai", label: "OpenAI", driver: "openai-compatible", baseUrl: "https://api.openai.com/v1", keyProvider: "openai", capabilities: ["text", "image", "audio", "embed"] },
  { id: "anthropic", label: "Anthropic", driver: "anthropic", baseUrl: "https://api.anthropic.com", keyProvider: "anthropic", capabilities: ["text"] },
  { id: "google", label: "Google Gemini", driver: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", keyProvider: "google", capabilities: ["text", "image", "embed"] },
  { id: "xai", label: "xAI (Grok)", driver: "openai-compatible", baseUrl: "https://api.x.ai/v1", keyProvider: "xai", capabilities: ["text", "image"] },
  { id: "mistral", label: "Mistral", driver: "openai-compatible", baseUrl: "https://api.mistral.ai/v1", keyProvider: "mistral", capabilities: ["text", "embed"] },
  { id: "groq", label: "Groq", driver: "openai-compatible", baseUrl: "https://api.groq.com/openai/v1", keyProvider: "groq", capabilities: ["text", "audio"] },
  { id: "openrouter", label: "OpenRouter", driver: "openai-compatible", baseUrl: "https://openrouter.ai/api/v1", keyProvider: "openrouter", capabilities: ["text", "image"] },
  { id: "deepseek", label: "DeepSeek", driver: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", keyProvider: "deepseek", capabilities: ["text"] },
  { id: "together", label: "Together AI", driver: "openai-compatible", baseUrl: "https://api.together.xyz/v1", keyProvider: "together", capabilities: ["text", "image", "embed"] },
  { id: "fireworks", label: "Fireworks AI", driver: "openai-compatible", baseUrl: "https://api.fireworks.ai/inference/v1", keyProvider: "fireworks", capabilities: ["text", "image", "embed"] },
  { id: "cerebras", label: "Cerebras", driver: "openai-compatible", baseUrl: "https://api.cerebras.ai/v1", keyProvider: "cerebras", capabilities: ["text"] },
  { id: "sambanova", label: "SambaNova", driver: "openai-compatible", baseUrl: "https://api.sambanova.ai/v1", keyProvider: "sambanova", capabilities: ["text"] },
  { id: "deepinfra", label: "DeepInfra", driver: "openai-compatible", baseUrl: "https://api.deepinfra.com/v1/openai", keyProvider: "deepinfra", capabilities: ["text", "image", "embed"] },
  { id: "novita", label: "Novita AI", driver: "openai-compatible", baseUrl: "https://api.novita.ai/v3/openai", keyProvider: "novita", capabilities: ["text", "image"] },
  { id: "cohere", label: "Cohere", driver: "openai-compatible", baseUrl: "https://api.cohere.com/compatibility/v1", keyProvider: "cohere", capabilities: ["text", "embed"] },
  { id: "perplexity", label: "Perplexity", driver: "openai-compatible", baseUrl: "https://api.perplexity.ai", keyProvider: "perplexity", capabilities: ["text"] },
  { id: "huggingface", label: "Hugging Face (Inference Providers)", driver: "openai-compatible", baseUrl: "https://router.huggingface.co/v1", keyProvider: "huggingface", capabilities: ["text"] },
  { id: "lambda", label: "Lambda", driver: "openai-compatible", baseUrl: "https://api.lambda.ai/v1", keyProvider: "lambda", capabilities: ["text"] },
  { id: "nebius", label: "Nebius AI Studio", driver: "openai-compatible", baseUrl: "https://api.studio.nebius.com/v1", keyProvider: "nebius", capabilities: ["text", "image"] },
  { id: "hyperbolic", label: "Hyperbolic", driver: "openai-compatible", baseUrl: "https://api.hyperbolic.xyz/v1", keyProvider: "hyperbolic", capabilities: ["text", "image"] },
  { id: "baseten", label: "Baseten", driver: "openai-compatible", baseUrl: "https://inference.baseten.co/v1", keyProvider: "baseten", capabilities: ["text"] },
  { id: "siliconflow", label: "SiliconFlow", driver: "openai-compatible", baseUrl: "https://api.siliconflow.cn/v1", keyProvider: "siliconflow", capabilities: ["text", "image", "embed"] },
  { id: "zhipu", label: "Zhipu AI (GLM)", driver: "openai-compatible", baseUrl: "https://open.bigmodel.cn/api/paas/v4", keyProvider: "zhipu", capabilities: ["text"] },
  { id: "moonshot", label: "Moonshot AI (Kimi)", driver: "openai-compatible", baseUrl: "https://api.moonshot.ai/v1", keyProvider: "moonshot", capabilities: ["text"] },
  { id: "dashscope", label: "Alibaba Cloud (Qwen)", driver: "openai-compatible", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", keyProvider: "dashscope", capabilities: ["text", "embed"] },
  { id: "qianfan", label: "Baidu (ERNIE)", driver: "openai-compatible", baseUrl: "https://qianfan.baidubce.com/v2", keyProvider: "qianfan", capabilities: ["text", "embed"] },
  { id: "minimax", label: "MiniMax", driver: "openai-compatible", baseUrl: "https://api.minimax.io/v1", keyProvider: "minimax", capabilities: ["text"] },
  { id: "higgsfield", label: "Higgsfield (video/image)", driver: "higgsfield", baseUrl: "https://api.higgsfield.ai", keyProvider: "higgsfield", capabilities: ["image", "video"], note: "Paid generation provider; pricing shown as transparency info only." },
  { id: "ollama", label: "Ollama (local)", driver: "ollama", baseUrl: "http://127.0.0.1:11434", keyProvider: "ollama", capabilities: ["text", "embed"], local: true },
  { id: "lmstudio", label: "LM Studio (local)", driver: "lmstudio", baseUrl: "http://127.0.0.1:1234", keyProvider: "lmstudio", capabilities: ["text"], local: true },
  { id: "llamacpp", label: "llama.cpp server (local)", driver: "llamacpp", baseUrl: "http://127.0.0.1:8080", keyProvider: "llamacpp", capabilities: ["text"], local: true },
];

/** The explicit exception to the no-typing rule (46649445): any unlisted OpenAI-compatible endpoint.
 *  Registration is just noxil.providers.add with this draft shape; documented here for the UI. */
export const CUSTOM_PROVIDER_DRAFT = {
  driver: "openai-compatible" as const,
  note: "User supplies baseUrl (https, or http on localhost), keyProvider and model ids. Same registry record as presets.",
};

export function getProviderPreset(id: string): NoxilProviderPreset | null {
  return NOXIL_PROVIDER_PRESETS.find((p) => p.id === id) ?? null;
}
