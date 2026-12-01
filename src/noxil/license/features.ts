/** Feature flags gated by the Noxil Pro license. Free features are never listed here. */
export const NOXIL_PRO_FEATURES = [
  "always-on-agent", // agent keeps running on every channel
  "scheduled-tasks", // cron / background tasks
  "encrypted-sync", // cross-device memory + settings sync
  "browser-agents", // browser / computer control
  "workflow-builder", // automations + templates
  "multi-agent-teams",
  "voice-packs", // premium voice packs, multilingual (Arabic MSA among others)
  "research-suite", // advanced document / research tools
  "connector-pack", // Gmail, Drive, Notion, Calendar
  "priority-updates",
] as const;

export type NoxilProFeature = (typeof NOXIL_PRO_FEATURES)[number];
/** "open" = gating switched off (NOXIL_FEATURE_GATING unset): everything unlocked. */
export type NoxilPlan = "free" | "pro" | "open";

export function isNoxilProFeature(value: string): value is NoxilProFeature {
  return (NOXIL_PRO_FEATURES as readonly string[]).includes(value);
}
