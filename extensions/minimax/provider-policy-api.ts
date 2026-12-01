// MiniMax policy module exposes static provider policy before runtime registration.
import type { ProviderDefaultThinkingPolicyContext } from "noxil/plugin-sdk/core";
import { resolveMinimaxFastModelId } from "noxil/plugin-sdk/provider-model-metadata";
import type { ProviderFastModePolicyContext } from "noxil/plugin-sdk/provider-model-types";
import { resolveMinimaxThinkingProfile } from "./thinking.js";

export function resolveFastModeSupport(ctx: ProviderFastModePolicyContext): boolean | undefined {
  if (!ctx.api || ctx.runtimeId !== "noxil") {
    return undefined;
  }
  return (
    resolveMinimaxFastModelId({ id: ctx.modelId, provider: ctx.provider, api: ctx.api }) !==
    undefined
  );
}

export function resolveThinkingProfile(context: ProviderDefaultThinkingPolicyContext) {
  return resolveMinimaxThinkingProfile(context.modelId);
}
