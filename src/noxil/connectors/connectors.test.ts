import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getApiConnector, NOXIL_API_CONNECTORS } from "./registry.js";
import { openConnectorState } from "./state.js";
import { NoxilConnectorError, verifyConnector } from "./verify.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-conn-test-"));

describe("connector catalog", () => {
  it("covers the user-specified set with telegram first-class and whatsapp experimental", () => {
    const ids = NOXIL_API_CONNECTORS.map((c) => c.id);
    for (const id of ["telegram", "github", "google-drive", "firebase", "cloudflare", "supabase", "linear", "vercel", "higgsfield", "huggingface", "whatsapp"]) {
      expect(ids).toContain(id);
    }
    expect(getApiConnector("whatsapp")?.experimental).toBe(true);
    expect(getApiConnector("telegram")?.experimental).toBeUndefined();
    expect(getApiConnector("higgsfield")?.notes).toMatch(/PAID/);
    expect(getApiConnector("supabase")?.extraFields?.[0]?.required).toBe(true);
    expect(getApiConnector("nope")).toBeNull();
  });
  it("every connector has a valid keyProvider id shape", () => {
    for (const c of NOXIL_API_CONNECTORS) {
      expect(c.keyProvider).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/);
    }
  });
});

describe("connection state", () => {
  it("set/get/remove with scope isolation", () => {
    const s = openConnectorState(tmp());
    s.set("u1", { id: "telegram", status: "connected", verifiedAt: new Date().toISOString(), detail: "bot @x" });
    expect(s.get("u1", "telegram")?.status).toBe("connected");
    expect(s.get("u2", "telegram")).toBeNull();
    expect(s.remove("u1", "telegram")).toBe(true);
    expect(s.remove("u1", "telegram")).toBe(false);
  });
  it("persists across opens", () => {
    const dir = tmp();
    openConnectorState(dir).set("u1", { id: "linear", status: "connected", verifiedAt: "2026-12-02T00:00:00Z" });
    expect(openConnectorState(dir).all("u1").length).toBe(1);
  });
});

describe("verifyConnector offline branches", () => {
  it("firebase validates service-account JSON shape without network", async () => {
    const c = getApiConnector("firebase")!;
    const good = await verifyConnector(c, JSON.stringify({ type: "service_account", project_id: "demo" }));
    expect(good.ok).toBe(true);
    expect(good.detail).toContain("demo");
    const bad = await verifyConnector(c, "not json");
    expect(bad.ok).toBe(false);
  });
  it("higgsfield and whatsapp are explicit unsupported verifies", async () => {
    await expect(verifyConnector(getApiConnector("higgsfield")!, "k")).rejects.toMatchObject({ code: "unsupported" });
    await expect(verifyConnector(getApiConnector("whatsapp")!, "k")).rejects.toMatchObject({ code: "unsupported" });
  });
  it("supabase requires a well-formed projectUrl", async () => {
    await expect(verifyConnector(getApiConnector("supabase")!, "k", { projectUrl: "http://evil.example" })).rejects.toMatchObject({ code: "invalid_params" });
  });
  it("unknown connector id throws not_found", async () => {
    await expect(verifyConnector({ ...getApiConnector("telegram")!, id: "mystery" }, "k")).rejects.toBeInstanceOf(NoxilConnectorError);
  });
});
