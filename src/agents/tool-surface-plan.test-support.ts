import type { NoxilConfig } from "../config/types.noxil.js";
import { prepareAgentToolSurfacePresentation } from "./tool-surface-plan.js";

export function createToolSurfacePresentationForTest(
  config: NoxilConfig = { tools: { codeMode: false, toolSearch: false } },
) {
  return prepareAgentToolSurfacePresentation({
    config,
    toolsEnabled: true,
    isRawModelRun: false,
    forceDirectMessageTool: false,
  });
}
