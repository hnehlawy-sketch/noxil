/** Published list prices, USD per 1M tokens. Approximate, source-dated, user-overridable (noxil.usage.setPrice).
 *  Noxil is a pure runner: this is transparency info on the customer's own provider account, never billing (46632133). */
export type ModelPrice = { providerId: string; modelPrefix: string; inputPer1M: number; outputPer1M: number; note?: string };

export const PRICE_TABLE_DATE = "2026-12-02";

export const NOXIL_DEFAULT_PRICES: readonly ModelPrice[] = [
  { providerId: "openai", modelPrefix: "gpt-4o-mini", inputPer1M: 0.15, outputPer1M: 0.6 },
  { providerId: "openai", modelPrefix: "gpt-4o", inputPer1M: 2.5, outputPer1M: 10 },
  { providerId: "anthropic", modelPrefix: "claude-haiku", inputPer1M: 0.8, outputPer1M: 4 },
  { providerId: "anthropic", modelPrefix: "claude-sonnet", inputPer1M: 3, outputPer1M: 15 },
  { providerId: "anthropic", modelPrefix: "claude-opus", inputPer1M: 15, outputPer1M: 75 },
  { providerId: "google", modelPrefix: "gemini-2.0-flash", inputPer1M: 0.1, outputPer1M: 0.4 },
  { providerId: "google", modelPrefix: "gemini-2.5-pro", inputPer1M: 1.25, outputPer1M: 10 },
  { providerId: "deepseek", modelPrefix: "deepseek-chat", inputPer1M: 0.27, outputPer1M: 1.1 },
  { providerId: "xai", modelPrefix: "grok-3-mini", inputPer1M: 0.3, outputPer1M: 0.5 },
  { providerId: "mistral", modelPrefix: "mistral-small", inputPer1M: 0.1, outputPer1M: 0.3 },
  { providerId: "mistral", modelPrefix: "mistral-large", inputPer1M: 2, outputPer1M: 6 },
];

/** Longest matching prefix wins; local providers (costTier 0) price as free. */
export function findPrice(
  table: readonly ModelPrice[],
  providerId: string,
  model: string,
): ModelPrice | null {
  let best: ModelPrice | null = null;
  for (const p of table) {
    if (p.providerId !== providerId) continue;
    if (!model.startsWith(p.modelPrefix)) continue;
    if (!best || p.modelPrefix.length > best.modelPrefix.length) best = p;
  }
  return best;
}

export function estimateCost(
  price: ModelPrice,
  inputTokens: number,
  outputTokens: number,
): number {
  return (inputTokens * price.inputPer1M + outputTokens * price.outputPer1M) / 1_000_000;
}
