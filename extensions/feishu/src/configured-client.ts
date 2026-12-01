import type { NoxilConfig } from "../runtime-api.js";
import { resolveFeishuRuntimeAccount } from "./accounts.js";
import { createFeishuClient } from "./client.js";

export function createConfiguredFeishuClient(params: {
  cfg: NoxilConfig;
  accountId?: string;
}): ReturnType<typeof createFeishuClient> {
  const account = resolveFeishuRuntimeAccount(params);
  if (!account.configured) {
    throw new Error(`Feishu account "${account.accountId}" not configured`);
  }
  return createFeishuClient(account);
}
