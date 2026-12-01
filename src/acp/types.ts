import { VERSION } from "../version.js";
export { normalizeAcpProvenanceMode } from "@noxil/acp-core/types";

/** ACP agent identity advertised during protocol initialization. */
export const ACP_AGENT_INFO = {
  name: "noxil-acp",
  title: "Noxil ACP Gateway",
  version: VERSION,
};
