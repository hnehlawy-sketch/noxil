import { describe, expect, it } from "vitest";
import { NOXIL_CONNECTORS, listConnectors } from "./catalog.js";

describe("noxil connectors", () => {
  it("has unique ids", () => {
    expect(new Set(NOXIL_CONNECTORS.map((c) => c.id)).size).toBe(NOXIL_CONNECTORS.length);
  });
  it("hides connectors not shipped and detects CLI presence", async () => {
    const shipped = new Set(["skill:gog", "skill:notion"]);
    const r = await listConnectors(async (k, s) => shipped.has(`${k}:${s}`), async (b) => b === "gog");
    expect(r.map((c) => c.id)).toEqual(["google-workspace", "notion"]);
    expect(r[0]?.detected).toBe("ready");
    expect(r[1]?.detected).toBe("unknown");
    const none = await listConnectors(async () => true, async () => false);
    expect(none.find((c) => c.id === "github")?.detected).toBe("needs-setup");
  });
});
