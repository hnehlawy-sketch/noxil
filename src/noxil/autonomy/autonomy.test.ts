import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { isValidCron, nextCronFire } from "./cron.js";
import { NoxilAutonomyError, openAutonomyStore } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-aut-test-"));

describe("cron", () => {
  it("validates standard forms incl. names, rejects bad ones", () => {
    for (const ok of ["*/15 * * * *", "0 9 * * MON-FRI", "30 4 1 jan *", "0 0 * * 7"]) expect(isValidCron(ok)).toBe(true);
    for (const bad of ["bad", "61 * * * *", "* * * *", "0 9 * * FUNDAY", "0 25 * * *"]) expect(isValidCron(bad)).toBe(false);
  });
  it("computes next fire: quarter-hours, weekday mornings, monday after friday", () => {
    const base = new Date("2026-12-02T00:07:22").getTime();
    expect(new Date(nextCronFire("*/15 * * * *", base)!).getMinutes()).toBe(15);
    const nine = new Date(nextCronFire("0 9 * * MON-FRI", base)!);
    expect([nine.getHours(), nine.getMinutes(), nine.getDate()]).toEqual([9, 0, 2]);
    expect(new Date(nextCronFire("0 9 * * MON-FRI", new Date("2026-12-04T09:00:00").getTime())!).getDay()).toBe(1);
    expect(nextCronFire("bogus", base)).toBeNull();
  });
  it("dom/dow both restricted means OR", () => {
    const next = new Date(nextCronFire("0 0 1 * MON", new Date("2026-12-02T12:00:00").getTime())!);
    expect(next.getDay() === 1 || next.getDate() === 1).toBe(true);
  });
});

describe("autonomy store", () => {
  it("task CRUD with validation and audit", () => {
    const s = openAutonomyStore(tmp());
    const task = s.addTask("u1", { name: "brief", cron: "0 8 * * *", prompt: "summarize", level: "read-only" });
    expect(() => s.addTask("u1", { name: "x", cron: "bad", prompt: "p", level: "read-only" })).toThrow(NoxilAutonomyError);
    expect(() => s.addTask("u1", { name: "x", cron: "0 8 * * *", prompt: "p", level: "root" })).toThrow(NoxilAutonomyError);
    s.updateTask("u1", task.id, { level: "act-local" });
    expect(s.getTask("u1", task.id)?.level).toBe("act-local");
    expect(s.auditLog("u1").map((e) => e.event)).toEqual(["task.created", "task.updated"]);
    expect(s.removeTask("u1", task.id)).toBe(true);
  });
  it("approval gate is one-shot and replay-proof", () => {
    const s = openAutonomyStore(tmp());
    const task = s.addTask("u1", { name: "poster", cron: "* * * * *", prompt: "post", level: "act-external" });
    const ap = s.requestApproval("u1", task.id, "post to telegram", "daily update");
    expect(() => s.consumeApproval("u1", ap.id)).toThrow(/not approved/);
    s.resolveApproval("u1", ap.id, "approved");
    expect(s.consumeApproval("u1", ap.id).action).toBe("post to telegram");
    expect(() => s.consumeApproval("u1", ap.id)).toThrow(/not found/);
    expect(s.auditLog("u1").map((e) => e.event)).toEqual(["task.created", "approval.requested", "approval.approved", "approval.consumed"]);
  });
  it("deny blocks consume; scopes are isolated", () => {
    const s = openAutonomyStore(tmp());
    const task = s.addTask("u1", { name: "t", cron: "* * * * *", prompt: "p", level: "act-external" });
    const ap = s.requestApproval("u1", task.id, "a", "d");
    s.resolveApproval("u1", ap.id, "denied");
    expect(() => s.consumeApproval("u1", ap.id)).toThrow(/denied/);
    expect(s.listApprovals("u2")).toEqual([]);
  });
  it("persists tasks, approvals and audit across opens", () => {
    const dir = tmp();
    const s = openAutonomyStore(dir);
    const task = s.addTask("u1", { name: "t", cron: "0 9 * * *", prompt: "p", level: "read-only" });
    s.markRun("u1", task.id, { ok: true, summary: "done" }, "2026-12-03T09:00:00");
    const got = openAutonomyStore(dir).getTask("u1", task.id);
    expect(got?.lastResult?.summary).toBe("done");
    expect(got?.nextRunAt).toBe("2026-12-03T09:00:00");
  });
});
