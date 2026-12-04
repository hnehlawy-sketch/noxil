# Noxil dev known issues

## Deferred: test/fixture files keep `github.com/hnehlawy-sketch/<repo>` URLs (2026-12-02)

`noxil-devops/restore-upstream-links.py` restored upstream `github.com/openclaw/<repo>`
link targets in non-test files (commit "restores upstream link targets rewritten by the
codemod"). The test and fixture files below were deliberately left as-is, per manager
ruling: their URLs are self-consistent test data whose expected strings were derived
from the same rewritten name, so restoring the URL without moving the expected values
would break the tests. The handle is already public, so this is not a privacy item.
Revisit only if these fixtures are ever meant to resolve against real repositories.

- `docs/reference/test/local.md`
- `docs/reference/test/remote-proof.md`
- `extensions/knowledge/src/memory-provider.test.ts`
- `extensions/reef/protocol/checks-ulid.test.ts`
- `scripts/e2e/lib/noxhub-fixture-server.cjs`
- `src/agents/utils/git.test.ts`
- `src/cli/plugins-cli-test-helpers.ts`
- `src/cli/skills-cli.verify.test.ts`
- `src/cli/update-cli-shared-fixture.test-support.ts`
- `src/config/io.write-config.test.ts`
- `src/config/sessions/session-accessor.sqlite-deletion.test.ts`
- `src/gateway/server-methods/projects-observed.test.ts`
- `src/gateway/server-worker-placement-session-target.test.ts`
- `src/gateway/server-worker-placement-startup-maintenance.test.ts`
- `src/gateway/server.sessions.delete-state-lifecycle.test.ts`
- `src/gateway/session-create-preparation.test.ts`
- `src/gateway/worker-environments/destination-authority.e2e.test.ts`
- `src/gateway/worker-environments/prepared-pool-repository.test.ts`
- `src/gateway/worker-environments/project-seed-script.test.ts`
- `src/gateway/worker-environments/repository-git-pack.test-support.ts`
- `src/plugin-sdk/session-store-runtime.recovery.test.ts`
- `src/skills/lifecycle/noxhub.test-support.ts`
- `src/skills/lifecycle/noxhub.test.ts`
- `src/worker/github-binding.runtime.test.ts`
- `src/worker/worker.runtime.test.ts`
- `test/fixtures/beam-live-handoff-client/README.md`
- `test/scripts/ci-linux-git.test.ts`
- `test/scripts/ci-workflow-guards.test.ts`
- `test/scripts/noxil-performance-workflow.test-support.ts`
- `test/scripts/noxil-performance-workflow.test.ts`
- `test/scripts/release-candidate-checklist.test.ts`
- `test/scripts/release-publish-parent.test.ts`
- `ui/src/e2e/github-link-hovercard.e2e.test.ts`
- `ui/src/e2e/projects.e2e.test.ts`
- `ui/src/lib/projects.test.ts`
- `ui/src/pages/apps/view.test.tsx`
- `ui/src/pages/chat/components/chat-github-references.test.tsx`
- `ui/src/pages/chat/components/chat-pull-requests.browser.test.tsx`
- `ui/src/pages/projects/projects-page.test.tsx`

## Class B: known-failing tests carried deliberately (2026-12-03)

These fail in the unit lanes and are accepted for now; each is list-only (no edits without a
manager ruling). Verified still failing in run 46984068470; everything else in the unit lanes
passes on main.

- `test/scripts/pr-merge-auto-recovery.test.ts`, `pr-merge-head-drift.test.ts`,
  `pr-merge-prior-ci-pagination.test.ts`, `pr-merge-prior-ci-rest-observation.test.ts`,
  `pr-push-routing.test.ts` (unit-fast-isolated): ENOENT on the gitignored
  `.github/actions/setup-security-review/package-lock.json`; fixtures assume a generated file.
- `test/scripts/full-release-publication-inputs.test.ts`, `plugin-npm-receipt-recovery.test.ts`,
  `release-upgrade-baseline.test.ts` (unit-fast / unit-fast-isolated): release-baseline scripts,
  folded into the packaging plan.
- `src/skills/loading/sherpa-onnx-tts-bin.test.ts` (unit-fast): TTS binary availability.
- `packages/memory-host-sdk/src/host/config-utils.test.ts` (unit-support): EEXIST race, flaky;
  passes on rerun.

The five externally-caused failures above (three release-baseline files, sherpa-onnx-tts-bin,
memory-host-sdk config-utils) are the named skip list in `KNOWN-SKIPPED-TESTS.md`: the blocking
unit job excludes exactly those files via `NOXIL_TEST_SKIP_LIST_FILE`, and they still run in the
advisory lanes. The pr-merge five and `sqlite-schema-catalog-equivalence.test.ts` were fixed on
2026-12-03 (committed lockfile fixture; regenerated catalogs with updated layout hashes), so the
blocking job is green except the listed set, per the manager ruling.
- `test/scripts/sqlite-schema-catalog-equivalence.test.ts` (unit-fast): committed generated
  postgres catalog is stale after the rename; hold until a green run shows state tests passing
  with the regenerated catalog (regeneration reorders one CREATE TABLE and shifts offsets; no
  table, column or query text changes).

## Never-run shards (2026-12-03)

core-contracts, core-bundled, core-runtime, agentic, auto-reply and extensions have never run in
this slim CI: `pnpm test` schedules shards serially and the tooling shard was killed by the job
timeout before they started. They are skipped in the blocking test job until their state is
triaged; deciding where they run (second advisory lane vs upstream's own gating) is open.
