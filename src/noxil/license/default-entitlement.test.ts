import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isFeatureGatingEnabled } from "../gate.js";
import { NOXIL_PRO_FEATURES } from "./features.js";
import { getEntitlement, openEntitlement } from "../service.js";

describe("noxil default entitlement (gating OFF)", () => {
  it("NOXIL_FEATURE_GATING is off unless exactly '1'", () => {
    expect(isFeatureGatingEnabled({})).toBe(false);
    expect(isFeatureGatingEnabled({ NOXIL_FEATURE_GATING: "0" })).toBe(false);
    expect(isFeatureGatingEnabled({ NOXIL_FEATURE_GATING: "true" })).toBe(false);
    expect(isFeatureGatingEnabled({ NOXIL_FEATURE_GATING: "1" })).toBe(true);
  });

  it("openEntitlement unlocks every Pro feature", () => {
    const ent = openEntitlement();
    expect(ent.plan).toBe("open");
    expect(ent.status).toBe("active");
    for (const feature of NOXIL_PRO_FEATURES) {
      expect(ent.features.has(feature)).toBe(true);
    }
  });

  it("getEntitlement returns the open plan by default, with no license state and no server", async () => {
    const ent = await getEntitlement({ env: {} });
    expect(ent.plan).toBe("open");
    expect(ent.status).toBe("active");
    expect(ent.features.size).toBe(NOXIL_PRO_FEATURES.length);
  });

  it("getEntitlement still opens everything when the variable is set to anything but '1'", async () => {
    const ent = await getEntitlement({ env: { NOXIL_FEATURE_GATING: "0" } });
    expect(ent.plan).toBe("open");
  });

  it("with gating enforced and no stored token the plan is free with no Pro features", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "noxil-license-"));
    const ent = await getEntitlement({ env: { NOXIL_FEATURE_GATING: "1" }, dir });
    expect(ent.plan).toBe("free");
    expect(ent.status).toBe("none");
    expect(ent.features.size).toBe(0);
  });
});
