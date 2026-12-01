import type { NoxilProFeature } from "./license/features.js";

/**
 * THE single monetization switch: env NOXIL_FEATURE_GATING.
 * Default (unset or anything but "1") = every feature unlocked for everyone, no locks anywhere.
 * Set NOXIL_FEATURE_GATING=1 to enforce the Pro feature map below and entitlement checks.
 * Nothing else in the code decides locking.
 */
export const NOXIL_METHOD_FEATURES: Readonly<Record<string, NoxilProFeature>> = {
  "cron.add": "scheduled-tasks",
  "cron.update": "scheduled-tasks",
  "cron.run": "scheduled-tasks",
  "cron.bind": "scheduled-tasks",
  "computer.invoke": "browser-agents",
};

export function featureForMethod(method: string): NoxilProFeature | undefined {
  return Object.hasOwn(NOXIL_METHOD_FEATURES, method) ? NOXIL_METHOD_FEATURES[method] : undefined;
}

export function isFeatureGatingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NOXIL_FEATURE_GATING === "1";
}
