import { describe, expect, it } from "vitest";
import { featureForMethod, isFeatureGatingEnabled } from "./gate.js";

describe("noxil gate", () => {
  it("maps write methods to features, leaves reads free", () => {
    expect(featureForMethod("cron.add")).toBe("scheduled-tasks");
    expect(featureForMethod("computer.invoke")).toBe("browser-agents");
    expect(featureForMethod("cron.list")).toBe(undefined);
    expect(featureForMethod("toString")).toBe(undefined);
  });
  it("is off unless NOXIL_FEATURE_GATING=1", () => {
    expect(isFeatureGatingEnabled({})).toBe(false);
    expect(isFeatureGatingEnabled({ NOXIL_FEATURE_GATING: "1" })).toBe(true);
  });
});
