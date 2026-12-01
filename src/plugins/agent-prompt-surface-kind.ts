import type { AgentPromptSurfaceKind } from "./types.js";

/** Normalizes legacy prompt surface names to current Noxil surface names. */
export function normalizeAgentPromptSurfaceKind(
  surface: AgentPromptSurfaceKind,
): AgentPromptSurfaceKind {
  return surface === "pi_main" ? "noxil_main" : surface;
}

/** True when a prompt surface targets the main Noxil prompt. */
export function isNoxilMainPromptSurface(surface: AgentPromptSurfaceKind): boolean {
  return normalizeAgentPromptSurfaceKind(surface) === "noxil_main";
}
