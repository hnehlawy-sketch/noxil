import { resolveAgentDir } from "noxil/plugin-sdk/agent-scope-runtime";
import type { NoxilConfig } from "noxil/plugin-sdk/provider-auth";
import { resolveApiKeyForProvider } from "noxil/plugin-sdk/provider-auth-runtime";
import { normalizeOptionalString } from "noxil/plugin-sdk/string-coerce-runtime";

export async function resolveXaiRealtimeApiKey(
  configApiKey: string | undefined,
  cfg: NoxilConfig | undefined,
  agentId?: string,
): Promise<string> {
  const direct =
    normalizeOptionalString(configApiKey) ?? normalizeOptionalString(process.env.XAI_API_KEY);
  if (direct) {
    return direct;
  }
  const auth = await resolveApiKeyForProvider({
    provider: "xai",
    cfg,
    ...(cfg && agentId ? { agentDir: resolveAgentDir(cfg, agentId) } : {}),
  });
  const oauthKey = normalizeOptionalString(auth?.apiKey);
  if (oauthKey) {
    return oauthKey;
  }
  throw new Error(
    "xAI credentials missing for realtime voice. Sign in with `noxil onboard --auth-choice xai-oauth`, run `noxil onboard --auth-choice xai-api-key`, or set XAI_API_KEY.",
  );
}
