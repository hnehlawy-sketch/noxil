import { getRuntimeConfig } from "../config/io.js";
import type { NoxilConfig } from "../config/types.noxil.js";
import type { loadIncognitoGatewaySessionEntryReadOnly } from "./session-utils-store.js";

export async function loadSessionEntryAsync(
  sessionKey: string,
  opts?: Parameters<typeof loadIncognitoGatewaySessionEntryReadOnly>[1],
  cfg: NoxilConfig = getRuntimeConfig(),
) {
  const { loadGatewaySessionEntryReadOnlyInWorker } =
    await import("./session-utils-store-worker.js");
  return loadGatewaySessionEntryReadOnlyInWorker({
    cfg,
    key: sessionKey,
    ...opts,
    excludeInternalEffects: true,
    readOnly: false,
  });
}
