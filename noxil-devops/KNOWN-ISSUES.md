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
