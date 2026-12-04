import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { resolveChannelEnv } from "./launcher-env.js";
import { openChannelsStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-launcher-env-"));
const TOKEN = "123456789:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("resolveChannelEnv", () => {
  it("returns nothing while the channel is disabled", async () => {
    const dir = tmp();
    const r = await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => TOKEN });
    expect(r).toEqual({ env: {}, skipped: "disabled" });
  });

  it("passes TELEGRAM_BOT_TOKEN once enabled", async () => {
    const dir = tmp();
    openChannelsStore(dir).enable("telegram", "telegram");
    const asked: string[] = [];
    const r = await resolveChannelEnv({ channelsDir: dir, resolveKey: async (id) => { asked.push(id); return TOKEN; } });
    expect(r.env).toEqual({ TELEGRAM_BOT_TOKEN: TOKEN });
    expect(asked).toEqual(["telegram"]);
  });

  it("drops the env again after disable", async () => {
    const dir = tmp();
    const s = openChannelsStore(dir);
    s.enable("telegram", "telegram");
    s.disable("telegram");
    expect((await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => TOKEN })).env).toEqual({});
  });

  it("skips when the key is gone, malformed, or the key manager throws", async () => {
    const dir = tmp();
    openChannelsStore(dir).enable("telegram", "telegram");
    expect((await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => null })).skipped).toBe("key-missing");
    expect((await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => "not-a-token" })).skipped).toBe("key-missing");
    expect((await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => { throw new Error("locked"); } })).skipped).toBe("key-error");
  });

  it("never writes the token to the channels file", async () => {
    const dir = tmp();
    openChannelsStore(dir).enable("telegram", "telegram");
    await resolveChannelEnv({ channelsDir: dir, resolveKey: async () => TOKEN });
    expect(fs.readFileSync(path.join(dir, "channels.json"), "utf8")).not.toContain(TOKEN);
  });
});
