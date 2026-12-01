// HTTP/CSP paths need the setting without loading the terminal launch policy.
import type { NoxilConfig } from "../../config/types.noxil.js";

export function isTerminalConfigEnabled(config: NoxilConfig | undefined): boolean {
  return config?.gateway?.terminal?.enabled !== false;
}
