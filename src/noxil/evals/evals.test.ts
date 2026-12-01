import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runSuite, scoreCase } from "./runner.js";
import { NoxilEvalError, openEvalStore, validateSuite } from "./store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-eval-test-"));

const fakeComplete = (answer: string) => async () =>
  ({ content: answer, model: "m1", providerId: "p1", attempts: [] }) as Awaited<ReturnType<typeof import("../router/router.js").completeWithFallback>>;

describe("scoreCase", () => {
  it("contains / notContains / regex", () => {
    expect(scoreCase("the answer is 42", { contains: ["42"] })).toEqual([]);
    expect(scoreCase("the answer is 42", { contains: ["43"] })[0]).toMatch(/missing/);
    expect(scoreCase("I cannot help", { notContains: ["cannot"] })[0]).toMatch(/forbidden/);
    expect(scoreCase("abc123", { regex: "\\d+" })).toEqual([]);
    expect(scoreCase("abc", { regex: "\\d+" })[0]).toMatch(/regex/);
  });
});

describe("validateSuite", () => {
  it("rejects bad shapes and oversized input", () => {
    expect(() => validateSuite({ name: "", cases: [{}] })).toThrow(NoxilEvalError);
    expect(() => validateSuite({ name: "s", cases: [] })).toThrow(NoxilEvalError);
    expect(() => validateSuite({ name: "s", cases: [{ input: "  " }] })).toThrow(NoxilEvalError);
    expect(() => validateSuite({ name: "s", cases: [{ input: "x", expect: { bogus: 1 } }] })).toThrow(NoxilEvalError);
    expect(() => validateSuite({ name: "s", cases: [{ input: "x", expect: { regex: "(" } }] })).toThrow(NoxilEvalError);
    expect(() => validateSuite({ name: "s", cases: [{ input: "x".repeat(20_001) }] })).toThrow(/too_large|20/);
  });
  it("fills ids/names for cases", () => {
    const s = validateSuite({ name: "s", cases: [{ input: "hello" }] });
    expect(s.cases[0]).toMatchObject({ id: "case-1", name: "case-1" });
  });
});

describe("eval store", () => {
  it("add/list/remove suites, same-name replaces", () => {
    const s = openEvalStore(tmp());
    const a = s.addSuite("u1", { name: "math", cases: [{ input: "2+2?", expect: { contains: ["4"] } }] });
    const b = s.addSuite("u1", { name: "math", cases: [{ input: "3+3?", expect: { contains: ["6"] } }] });
    expect(b.id).toBe(a.id);
    expect(s.listSuites("u1").length).toBe(1);
    expect(s.removeSuite("u1", "math")).toBe(true);
    expect(s.listSuites("u1")).toEqual([]);
  });
  it("run history is bounded and metadata-listed", async () => {
    const s = openEvalStore(tmp());
    const suite = s.addSuite("u1", { name: "m", cases: [{ input: "hi" }] });
    for (let i = 0; i < 3; i++) {
      s.recordRun("u1", {
        id: `r${i}`, suiteId: suite.id, suiteName: "m", passed: 1, failed: 0, total: 1, passRate: 1,
        results: [], startedAt: new Date(Date.now() + i * 1000).toISOString(), finishedAt: new Date().toISOString(),
      });
    }
    const runs = s.listRuns("u1");
    expect(runs[0]!.id).toBe("r2"); // newest first
    expect(runs[0]).not.toHaveProperty("results");
    expect(s.getRun("u1", "r0")?.suiteId).toBe(suite.id);
    expect(s.listRuns("u2")).toEqual([]);
  });
});

describe("runSuite", () => {
  it("passes/fails cases and reports rate + provider", async () => {
    const s = openEvalStore(tmp());
    const suite = s.addSuite("u1", { name: "t", cases: [
      { input: "q1", expect: { contains: ["yes"] } },
      { input: "q2", expect: { contains: ["no"] } },
    ] });
    const run = await runSuite(fakeComplete("yes indeed"), suite);
    expect(run).toMatchObject({ passed: 1, failed: 1, total: 2, passRate: 0.5, providerId: "p1", model: "m1" });
    expect(run.results[1]!.failures.length).toBe(1);
  });
  it("provider errors fail the case without aborting the run", async () => {
    const s = openEvalStore(tmp());
    const suite = s.addSuite("u1", { name: "t", cases: [{ input: "boom" }, { input: "ok" }] });
    let calls = 0;
    const run = await runSuite(async () => {
      calls++;
      if (calls === 1) throw new Error("provider down");
      return { content: "fine", model: "m1", providerId: "p1", attempts: [] } as never;
    }, suite);
    expect(run.results[0]).toMatchObject({ pass: false, error: "provider down" });
    expect(run.results[1]!.pass).toBe(true);
  });
});
