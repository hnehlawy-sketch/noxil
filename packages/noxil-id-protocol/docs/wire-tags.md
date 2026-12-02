# Wire tags (v1)

Every domain-separation string, HKDF salt/info and header name in the Noxil ID protocol uses the
`noxil` prefix. Producers and verifiers use the same set; there are no old-prefix tags left in
`packages/noxil-id-protocol`, `src/gateway/noxil-id`, `src/node-host` or `apps/shared/NoxilKit`.

| Use | Tag |
| --- | --- |
| Signed statement envelope | `"noxil/<type>/v1\0"` (`statements/envelope.ts`) |
| Discovery request signature | `"noxil/discovery-request/v1\0"` |
| Peer key proof | `"noxil/peer-key-proof/v1\0"` |
| Discovery signature header | `noxil-signature` |
| Invite proof (HMAC) | `"noxil/invite-proof/v1\0"` |
| Invite proof-key HKDF salt | `"noxil/invite/v1"` (info `proof-key`) |
| Node invite proof (HMAC) | `"noxil/node-invite-proof/v1\0"` |
| Node verification code | `"noxil/node-verification-code/v1\0"` |
| Owner root seed salt | `"noxil/owner-root/v1"` |
| Member recovery seed | `"noxil/member-recovery/v1"` |
| SAS | `"noxil/sas/v1"`, MAC key `"noxil/sas-mac/v1"` |

Changing any tag changes every signature, HMAC and derived key built with it. The test vectors in
`fixtures/v1-draft/statements.json` are produced by `buildStatementVectors()` (test keys only) and
must be regenerated whenever a tag changes.

## Swift and other clients

Swift clients (`apps/shared/NoxilKit`) and any other client must use these same `noxil` tags; a
client that still signs or derives with an old prefix will fail verification.

Known issue: the Swift test fixtures `apps/shared/NoxilKit/Tests/NoxilKitTests/Fixtures/NoxilIDNodeEnrollment.json`
and `NoxilIDOwnerEnrollment.json` still hold vectors made under the old tags. No generator for them
is committed, and Swift tests do not run in CI, so they are stale and will fail on macOS. Regenerate
them from `buildStatementVectors()` plus the enrollment, SAS and reset helpers once a generator exists.
