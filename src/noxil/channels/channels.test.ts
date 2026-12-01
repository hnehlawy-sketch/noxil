import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openChannelsStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-channels-test-"));

describe("channels wiring", () => {
  it("default disabled; enable/disable persists; token never stored", () => {
    const dir = tmp();
    const s = openChannelsStore(dir);
    expect(s.get("telegram")).toEqual({ enabled: false, keyProvider: null });
    s.enable("telegram", "telegram");
    const w = openChannelsStore(dir).get("telegram");
    expect(w.enabled).toBe(true);
    expect(w.keyProvider).toBe("telegram");
    const raw = fs.readFileSync(path.join(dir, "channels.json"), "utf8");
    expect(raw).not.toMatch(/:\d{9}:[A-Za-z0-9_-]{30,}/); // no bot token on disk
    s.disable("telegram");
    expect(openChannelsStore(dir).get("telegram").enabled).toBe(false);
    expect(openChannelsStore(dir).get("telegram").keyProvider).toBe("telegram"); // key ref kept for re-enable
  });
});
