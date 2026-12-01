// Run: pnpm test:sessions:paths:bench
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { normalizeAgentId } from "../src/routing/session-key.js";
import { resolveNoxilAgentSqlitePath } from "../src/state/noxil-agent-db.paths.js";
import { resolveNoxilStateSqlitePath } from "../src/state/noxil-state-db.paths.js";

type Options = Parameters<typeof resolveNoxilAgentSqlitePath>[0];

// Pre-cache implementation, kept here to compare identical work in one process.
function baseline(options: Options): string {
  const agentId = normalizeAgentId(options.agentId);
  return path.resolve(
    options.path ??
      path.join(
        path.dirname(path.dirname(resolveNoxilStateSqlitePath(options.env ?? process.env))),
        "agents",
        agentId,
        "agent",
        "noxil-agent.sqlite",
      ),
  );
}

const env = { NOXIL_STATE_DIR: path.join(os.tmpdir(), "noxil-path-bench") };
const scans = 50;
let checksum = 0;

function measure(resolve: (options: Options) => string, rows: Options[]): number {
  const start = performance.now();
  for (let scan = 0; scan < scans; scan++) {
    for (const row of rows) {
      checksum += resolve(row).length;
    }
  }
  return ((performance.now() - start) * 1e6) / (scans * rows.length);
}

console.log(JSON.stringify({ node: process.version, platform: process.platform, scans }));
for (const agents of [1, 8, 512]) {
  const rows = Array.from({ length: 4428 }, (_, i) => ({ agentId: `bench-${i % agents}`, env }));
  for (const row of rows) {
    assert.equal(resolveNoxilAgentSqlitePath(row), baseline(row));
  }
  measure(baseline, rows);
  measure(resolveNoxilAgentSqlitePath, rows);
  const before: number[] = [];
  const after: number[] = [];
  for (let sample = 0; sample < 7; sample++) {
    // Alternate order so thermal/load drift does not always favor one side.
    if (sample % 2 === 0) {
      before.push(measure(baseline, rows));
      after.push(measure(resolveNoxilAgentSqlitePath, rows));
    } else {
      after.push(measure(resolveNoxilAgentSqlitePath, rows));
      before.push(measure(baseline, rows));
    }
  }
  const beforeNs = before.toSorted((a, b) => a - b)[3];
  const afterNs = after.toSorted((a, b) => a - b)[3];
  assert.ok(beforeNs !== undefined && afterNs !== undefined);
  console.log(
    JSON.stringify({
      rows: rows.length,
      agents,
      beforeNs: Math.round(beforeNs),
      afterNs: Math.round(afterNs),
      reductionPercent: Math.round((1 - afterNs / beforeNs) * 100),
    }),
  );
}
console.log(JSON.stringify({ checksum }));
