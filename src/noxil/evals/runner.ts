import { randomUUID } from "node:crypto";
import type { NoxilChatMessage } from "../router/drivers.js";
import type { completeWithFallback } from "../router/router.js";
import type { EvalCaseResult, EvalRun, EvalSuite } from "./store.js";

export const CONTENT_SNIP = 2000;

/** Score one completion against case expectations. Returns failure reasons (empty = pass). */
export function scoreCase(content: string, expect: EvalSuite["cases"][number]["expect"]): string[] {
  const failures: string[] = [];
  for (const s of expect.contains ?? []) {
    if (!content.includes(s)) failures.push(`missing expected substring: ${JSON.stringify(s.slice(0, 80))}`);
  }
  for (const s of expect.notContains ?? []) {
    if (content.includes(s)) failures.push(`forbidden substring present: ${JSON.stringify(s.slice(0, 80))}`);
  }
  if (expect.regex && !new RegExp(expect.regex).test(content)) failures.push(`regex not matched: ${expect.regex.slice(0, 80)}`);
  return failures;
}

type CompleteFn = typeof completeWithFallback;

/** Run a suite through the router. A case with a provider error fails with its error recorded; the run continues. */
export async function runSuite(
  complete: (req: { messages: NoxilChatMessage[]; provider?: string; maxCostTier?: number }) => ReturnType<CompleteFn>,
  suite: EvalSuite,
  opts?: { provider?: string; maxCostTier?: number },
): Promise<EvalRun> {
  const startedAt = new Date().toISOString();
  const results: EvalCaseResult[] = [];
  let providerId: string | undefined;
  let model: string | undefined;
  for (const c of suite.cases) {
    const started = Date.now();
    try {
      const r = await complete({
        messages: [{ role: "user", content: c.input }],
        ...(opts?.provider ? { provider: opts.provider } : {}),
        ...(opts?.maxCostTier !== undefined ? { maxCostTier: opts.maxCostTier } : {}),
      });
      providerId ??= r.providerId;
      model ??= r.model;
      const failures = scoreCase(r.content, c.expect);
      results.push({
        caseId: c.id, name: c.name, pass: failures.length === 0, failures,
        latencyMs: Date.now() - started, content: r.content.slice(0, CONTENT_SNIP),
      });
    } catch (e) {
      results.push({
        caseId: c.id, name: c.name, pass: false, failures: ["provider call failed"],
        latencyMs: Date.now() - started, content: "", error: (e as Error).message.slice(0, 300),
      });
    }
  }
  const passed = results.filter((r) => r.pass).length;
  return {
    id: randomUUID(), suiteId: suite.id, suiteName: suite.name,
    ...(providerId ? { providerId } : {}), ...(model ? { model } : {}),
    passed, failed: results.length - passed, total: results.length,
    passRate: results.length ? passed / results.length : 0,
    results, startedAt, finishedAt: new Date().toISOString(),
  };
}
