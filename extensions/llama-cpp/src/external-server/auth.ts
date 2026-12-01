import type { NoxilConfig } from "noxil/plugin-sdk/provider-auth";
import { resolveApiKeyForProvider } from "noxil/plugin-sdk/provider-auth-runtime";
import { resolveConfiguredSecretInputString } from "noxil/plugin-sdk/secret-input-runtime";
import { asOptionalRecord } from "noxil/plugin-sdk/string-coerce-runtime";
import { resolveLlamaServerRequestApiKey } from "./auth-policy.js";
import { LLAMA_CPP_SERVER, type LlamaServerIdentity } from "./defaults.js";

export async function resolveLlamaServerProviderHeaders(params: {
  server?: LlamaServerIdentity;
  config?: NoxilConfig;
  env?: NodeJS.ProcessEnv;
  headers?: unknown;
}): Promise<Record<string, string> | undefined> {
  const headers = asOptionalRecord(params.headers);
  if (!headers) {
    return undefined;
  }
  const resolved: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!params.config) {
      if (typeof value === "string" && value.trim()) {
        resolved[name] = value.trim();
      }
      continue;
    }
    const path = `models.providers.${(params.server ?? LLAMA_CPP_SERVER).id}.headers[${JSON.stringify(name)}]`;
    const header = await resolveConfiguredSecretInputString({
      config: params.config,
      env: params.env ?? process.env,
      value,
      path,
      unresolvedReasonStyle: "detailed",
    });
    if (header.unresolvedRefReason) {
      throw new Error(`${path}: ${header.unresolvedRefReason}`);
    }
    if (header.value) {
      resolved[name] = header.value;
    }
  }
  return Object.keys(resolved).length > 0 ? resolved : undefined;
}

export async function resolveLlamaServerRuntimeApiKey(params: {
  server?: LlamaServerIdentity;
  config?: NoxilConfig;
  agentDir?: string;
  profileId?: string;
}): Promise<string | undefined> {
  const server = params.server ?? LLAMA_CPP_SERVER;
  const auth = await resolveApiKeyForProvider({
    provider: server.id,
    cfg: params.config,
    agentDir: params.agentDir,
    profileId: params.profileId,
    lockedProfile: params.profileId !== undefined,
  });
  return resolveLlamaServerRequestApiKey(server, auth.apiKey);
}
