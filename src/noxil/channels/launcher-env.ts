import { openChannelsStore } from "./store.js";

/** Desktop launcher side of the Telegram channel (docs/noxil-api.md section 17).
 *  The launcher calls this right before it spawns the gateway. It reads the wiring written by
 *  `noxil.channels.enable`, resolves the saved bot token from the key manager and returns the env
 *  entries to merge into the child process. The token is never written to disk or logged here. */
export type ChannelEnvDeps = {
  /** Directory that holds channels.json (the same dir the gateway uses: <NOXIL_STATE_DIR>/channels). */
  channelsDir: string;
  /** Resolve a key-manager id to its secret, or null when nothing is saved. */
  resolveKey: (keyProvider: string) => Promise<string | null>;
};

export type ChannelEnvResult = {
  env: Record<string, string>;
  /** Why the channel is not live, when it is not. Safe to show in the UI or a log line. */
  skipped?: "disabled" | "no-key-ref" | "key-missing" | "key-error";
};

const TELEGRAM_TOKEN_SHAPE = /^\d{5,}:[A-Za-z0-9_-]{20,}$/;

export async function resolveChannelEnv(deps: ChannelEnvDeps): Promise<ChannelEnvResult> {
  const wiring = openChannelsStore(deps.channelsDir).get("telegram");
  if (!wiring.enabled) return { env: {}, skipped: "disabled" };
  if (!wiring.keyProvider) return { env: {}, skipped: "no-key-ref" };
  let token: string | null;
  try {
    token = await deps.resolveKey(wiring.keyProvider);
  } catch {
    return { env: {}, skipped: "key-error" };
  }
  if (!token || !TELEGRAM_TOKEN_SHAPE.test(token.trim())) return { env: {}, skipped: "key-missing" };
  return { env: { TELEGRAM_BOT_TOKEN: token.trim() } };
}
