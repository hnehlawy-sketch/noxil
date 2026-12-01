import path from "node:path";
import { openConnectorState, type NoxilConnectorState } from "./state.js";

let state: NoxilConnectorState | null = null;

export function getNoxilConnectorState(): NoxilConnectorState {
  if (!state) {
    const dir = process.env.NOXIL_STATE_DIR
      ? path.join(process.env.NOXIL_STATE_DIR, "connectors")
      : path.join(process.cwd(), ".noxil", "connectors");
    state = openConnectorState(dir);
  }
  return state;
}

/** Test hook. */
export function resetNoxilConnectorState(): void {
  state = null;
}
