import { describe, expect, it } from "vitest";
import { NOXIL_FEATURE_IDS, readFeatureLocked } from "./contract.ts";
import { createMockNoxilApi, maskHint } from "./mock.ts";

describe("noxil contract helpers", () => {
  it("reads feature_locked details from gateway errors", () => {
    const error = Object.assign(new Error("FORBIDDEN"), {
      code: "FORBIDDEN",
      details: { code: "feature_locked", feature: "scheduled-tasks" },
    });
    expect(readFeatureLocked(error)).toEqual({
      code: "feature_locked",
      feature: "scheduled-tasks",
    });
    expect(readFeatureLocked(new Error("nope"))).toBeNull();
    expect(readFeatureLocked(null)).toBeNull();
    expect(readFeatureLocked({ details: { code: "other" } })).toBeNull();
  });

  it("masks secrets on list", () => {
    expect(maskHint("sk-abc123def456")).toBe("sk-...f456");
  });
});

describe("mock noxil api", () => {
  it("defaults to the unlocked build: plan open, gating false, all features", async () => {
    const api = createMockNoxilApi();
    const status = await api.licenseStatus();
    expect(status.plan).toBe("open");
    expect(status.gating).toBe(false);
    expect(status.features).toEqual([...NOXIL_FEATURE_IDS]);
  });

  it("gating mode starts free with no features", async () => {
    const api = createMockNoxilApi({ gating: true });
    const status = await api.licenseStatus();
    expect(status.plan).toBe("free");
    expect(status.gating).toBe(true);
    expect(status.features).toEqual([]);
  });

  it("rejects malformed license tokens", async () => {
    const api = createMockNoxilApi();
    await expect(api.licenseActivate("not-a-token")).rejects.toMatchObject({
      code: "malformed",
    });
  });

  it("validates provider ids and never returns full secrets", async () => {
    const api = createMockNoxilApi();
    await expect(api.keysSave("Bad Provider!", "x")).rejects.toMatchObject({
      code: "invalid_provider",
    });
    await expect(api.keysSave("noxil-sync-session", "x")).rejects.toMatchObject({
      code: "reserved_provider",
    });
    await api.keysSave("openai", "sk-test1234567890abcd");
    const list = await api.keysList();
    expect(list).toEqual([{ provider: "openai", hint: "sk-...abcd" }]);
    expect(JSON.stringify(list)).not.toContain("sk-test1234567890abcd");
    expect(await api.keysTest("openai")).toEqual({ ok: true });
    expect(await api.keysTest("missing")).toEqual({ ok: false, error: "not_found" });
    await api.keysRemove("openai");
    expect(await api.keysList()).toEqual([]);
  });

  it("runs the sync email-code flow and version-conflicts on stale pushes", async () => {
    const api = createMockNoxilApi();
    expect(await api.syncStatus()).toMatchObject({ signedIn: false });
    await api.syncRequestCode("user@example.com");
    await api.syncVerifyCode("user@example.com", "123456");
    expect(await api.syncStatus()).toMatchObject({ signedIn: true });

    await expect(api.syncSetPassphrase("short")).rejects.toMatchObject({
      code: "passphrase_too_short",
    });
    await api.syncSetPassphrase("long-enough-passphrase");

    expect(await api.syncPull("sessions")).toEqual({ version: 0, data: null });
    expect(await api.syncPush("sessions", { a: 1 }, 0)).toEqual({ version: 1 });
    await expect(api.syncPush("sessions", { a: 2 }, 0)).rejects.toMatchObject({
      details: { code: "version_conflict", version: 1 },
    });
    expect(await api.syncPush("sessions", { a: 2 }, 1)).toEqual({ version: 2 });
    expect(await api.syncPull("sessions")).toEqual({ version: 2, data: { a: 2 } });
  });

  it("reports up-to-date for update.check by default", async () => {
    const api = createMockNoxilApi();
    expect(await api.updateCheck("stable")).toEqual({ status: "up-to-date" });
  });
});
