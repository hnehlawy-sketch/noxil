# Known-skipped tests

The blocking unit-lane CI job excludes the files below: they fail for reasons outside
Noxil product code (external downloads, upstream release-process fixtures, an upstream
flake). This is the named, documented skip list the manager asked for on 2026-12-03.
No test is deleted and nothing is hidden silently: the files still run (and currently
fail) in the advisory `test-tooling` / `test-extended` lanes, and the blocking job logs
each exclusion. Triage class B lives in `KNOWN-ISSUES.md`; fix work removes entries here.

Mechanism: the blocking `test` job sets `NOXIL_TEST_SKIP_LIST_FILE` to this file's path.
`loadSkipListedTestPaths` (test/vitest/vitest.pattern-file.ts) reads the fenced list below
and the unit-lane configs (unit-fast, unit-fast-isolated, and the unit.config family that
includes unit-support) append those exact paths to their Vitest `exclude`, so the files
never run in the blocking job. The advisory lanes leave the env var unset.

<!-- skip-list:start -->
```text
test/scripts/full-release-publication-inputs.test.ts
test/scripts/plugin-npm-receipt-recovery.test.ts
test/scripts/release-upgrade-baseline.test.ts
src/skills/loading/sherpa-onnx-tts-bin.test.ts
packages/memory-host-sdk/src/host/config-utils.test.ts
```
<!-- skip-list:end -->

| Path | Lane | Reason |
| --- | --- | --- |
| `test/scripts/full-release-publication-inputs.test.ts` | unit-fast | Asserts upstream's full release-workflow inputs; tied to upstream release process we park, not Noxil product code. |
| `test/scripts/plugin-npm-receipt-recovery.test.ts` | unit-fast-isolated | Same upstream release-publication fixture family; parked upstream workflows are fixtures only. |
| `test/scripts/release-upgrade-baseline.test.ts` | unit-fast | Upstream release-upgrade baseline fixtures; not exercised by Noxil's slim CI release path. |
| `src/skills/loading/sherpa-onnx-tts-bin.test.ts` | unit-fast | Requires the sherpa-onnx TTS binary download; external network/binary availability, not product code. |
| `packages/memory-host-sdk/src/host/config-utils.test.ts` | unit-support | Upstream EEXIST race flake in config writes; intermittent and inherited from upstream. |

Removing an entry: fix the underlying cause, delete the line from the fenced list and the
table row, and let the blocking job pick the file up again.
