# Noxil backend API contract (v0.1, draft)

Status legend: IMPLEMENTED = code exists in this repo with tests. PLANNED = contract only, frontend may rely on the shape.
Backend only. The UI must not read keys or tokens directly. It calls gateway methods below.

## 1. Entitlements (IMPLEMENTED: src/noxil/license/)
**Everything is unlocked for everyone by default.** The single switch is env `NOXIL_FEATURE_GATING` (default unset = off = all features unlocked, no locks, no plans shown). `NOXIL_FEATURE_GATING=1` turns enforcement on for a future paid model; nothing else decides locking. UI must not show locks, plan names or upgrade prompts unless `noxil.license.status` returns `gating: true`.
Feature ids (stable):
`always-on-agent, scheduled-tasks, encrypted-sync, browser-agents, workflow-builder, multi-agent-teams, voice-packs, research-suite, connector-pack, priority-updates`.
Monetization is decided later; when gating is on, the gated set is `features.ts` + `gate.ts`.

Entitlement object (what the UI receives):
```
{ plan: "open"|"free"|"pro", status: "none"|"active"|"grace"|"expired",
  gating: boolean,               // false = everything unlocked (plan "open", all features listed)
  features: string[],            // unlocked feature ids
  validUntil?: number }          // epoch seconds (end of period, or end of offline grace)
```
`grace` = paid period ended but the device is inside the offline grace (default 5 days, max 14). UI should show a soft "renew" notice.
`expired` = back to free. `none` = never activated.

License token: `nx1.<b64url payload>.<b64url Ed25519 signature>`. Payload `{v:1,kid,sub,plan,features[],iat,exp,graceDays?,deviceId?}`.
The app holds only public keys (rotation by `kid`). A token cannot be forged by editing local files. Clock rollback guard included.
Honest limit: a determined user can patch the local app. Real protection is server-side value (sync, updates, cloud connectors).

## 2. Gateway methods for the UI (namespace `noxil.*`)
- (IMPLEMENTED in src/gateway/server-methods/noxil.ts; refresh and portal return UNAVAILABLE until the server exists)
- `noxil.license.status` -> Entitlement
- `noxil.license.activate {token}` -> Entitlement | error `{code: malformed|unknown-key|bad-signature|bad-payload|device-mismatch}`
- `noxil.license.refresh` -> Entitlement (calls the license server, section 4)
- `noxil.license.portal` -> `{url}` billing portal link
- `noxil.keys.list` -> `[{provider, hint}]` hint is masked like `sk-...cdef`. Full keys are never returned.
- `noxil.keys.save {provider, secret}` -> `{ok}`; provider id regex `^[a-z0-9][a-z0-9._-]{0,63}$`
- `noxil.keys.test {provider}` -> `{ok, error?}` makes one minimal call to the provider with the stored key
- `noxil.keys.remove {provider}` -> `{ok}`
- Locked feature call without entitlement -> error `{code:"feature_locked", feature:"<id>"}` so the UI can show an upgrade prompt.

### Setup assistant
- `noxil.setup.options {kind}` -> guided first-run choices served by the system agent (`src/gateway/server-methods/system-agent.ts`).
UI copy requirement: show that API spend is billed by the provider to the user's own account.

### Feature gate (IMPLEMENTED: src/noxil/gate.ts, hook in src/gateway/server-methods.ts)
Locked write methods: `cron.add, cron.update, cron.run, cron.bind` (scheduled-tasks) and `computer.invoke` (browser-agents). Reads stay free.
Locked call -> error `{code:"FORBIDDEN", details:{code:"feature_locked", feature:"<id>"}}`. Enforcement exists only when `NOXIL_FEATURE_GATING=1`; by default no method is ever locked.

## 3. Key storage (IMPLEMENTED: src/noxil/keys/keystore.ts)
Keys stay on the device. Backends: macOS Keychain (`security`), Linux libsecret (`secret-tool`, secret via stdin), Windows DPAPI (CurrentUser, via PowerShell stdin; logic tested with a fake runner, NOT run on real Windows), encrypted file fallback (AES-256-GCM, scrypt-derived key from a passphrase).
Known limit: macOS adapter passes the secret on argv for a moment. A native addon would remove that.

## 4. License / update server (IMPLEMENTED as reference: server/license-server/server.mjs, e2e.mjs)
Reference build is in-memory and dependency-free (login codes only returned when NOXIL_DEV_CODES=1; no mail, DB or payment adapter yet). Extra endpoint `GET /v1/public-key` -> `{kid, pem}`. `/v1/billing/portal` returns 501 until a payment adapter is set; `/v1/update/check` returns `latest:null`.
All JSON over HTTPS. Base URL is a config value `noxil.server.baseUrl` (placeholder, domain not owned yet).
- `POST /v1/auth/login {email}` -> emails a one-time code; `POST /v1/auth/verify {email, code}` -> `{session}`
- `POST /v1/license/refresh` (Bearer session, body `{deviceId}`) -> `{token}` signed `nx1` token (30 days + grace)
- `GET  /v1/update/check?channel=stable|beta&version=X&platform=P` -> `{latest, url, sha256, notes, signed:{manifest, signature}}` or `{latest:null}`. Manifests are signed with a separate Ed25519 release key. The client MUST verify `signed` against its pinned release public key and the sha256 of the download before installing. Beta channel also sees stable. SemVer prerelease ordering (1.3.0-beta.1 < 1.3.0). Only https URLs.
- `POST /v1/billing/checkout {successUrl?, cancelUrl?}` (Bearer) -> `{url}` hosted checkout; `POST /v1/billing/portal {returnUrl?}` (Bearer) -> `{url}`. 501 if no payment adapter is configured, 502 on provider error. Only https return URLs are accepted.
- `POST /v1/billing/webhook/{adapter}` provider webhook (signature verified; sets plan and period end). Adapters: `stripe` (card, env STRIPE_SECRET_KEY / STRIPE_PRICE_ID / STRIPE_WEBHOOK_SECRET; not yet tried against live Stripe), `mock` (dev only). Crypto and regional adapters plug in via `registerAdapter`.
- Pricing is USD ($19/month Pro). Default payment methods are global: card (Stripe-type provider) and crypto. Region-specific methods are optional pluggable adapters behind a `PaymentAdapter` interface on the server (`createCheckout`, `handleWebhook`, `portalUrl`). The server hides the provider behind the portal URL and webhook, so the app does not change. The concrete provider and legal entity are still the owner's open decision.

## Language
All API strings, error messages and docs are English. UI localization (Arabic MSA later) is the frontend's i18n layer; the backend only returns stable error codes and feature ids, never display text the UI must translate.
Telemetry: none by default. Any future telemetry is opt-in.

## 5. Sync (IMPLEMENTED reference: server/license-server/sync.mjs, client crypto src/noxil/sync/crypto.ts)
Routes (Bearer session; with `NOXIL_FEATURE_GATING=1` also needs a paid plan, else 402 `pro_required`; by default any signed-in account): `GET /v1/sync` (list), `GET|PUT|DELETE /v1/sync/{collection}`. PUT needs `If-Match: <current version>` (0 to create); stale -> 409 `{version}`. Limits: 1 MB per blob, 50 collections, 20 MB per account. Client: AES-256-GCM, scrypt key from the user's passphrase, AAD binds (collection, version). Lost passphrase = unrecoverable by design. Original design note:
End-to-end encrypted: client encrypts memory/settings with a key derived from the user's passphrase; server stores opaque blobs: `PUT/GET /v1/sync/{collection}` with `If-Match` versions. Server can't read content.

## 6. Gateway methods added for the unlocked build (IMPLEMENTED in code; handler file only syntax-checked, see report)
Config env: `NOXIL_SERVER_URL` (license/sync server, https or localhost), `NOXIL_RELEASE_PUBLIC_KEY_PEM` (pinned update key), `NOXIL_VERSION`.
Sync credentials (session, passphrase) are stored in the device key manager under reserved ids `noxil-sync-*`; `noxil.keys.list` hides them and `noxil.keys.save` rejects that prefix.
- `noxil.sync.status` -> `{signedIn, hasPassphrase, collections?:[{name,version,updatedAt}]}`
- `noxil.sync.requestCode {email}` / `noxil.sync.verifyCode {email, code}` -> `{ok}` (passwordless email code)
- `noxil.sync.setPassphrase {passphrase}` (min 8 chars) / `noxil.sync.signOut`
- `noxil.sync.push {collection, data, baseVersion}` -> `{version}`; conflict -> error details `{code:"version_conflict", version}`
- `noxil.sync.pull {collection}` -> `{version, data}` (`{version:0,data:null}` if none); wrong passphrase -> details code `wrong_passphrase_or_tampered`
- `noxil.templates.list` -> `{templates:[{id,title,description,category,cron,vars:[{key,label,default}],prompt}]}`
- `noxil.templates.instantiate {id, vars?, tz?, cron?}` -> `{cronAdd}`: params ready to pass to `cron.add` (isolated agentTurn on a cron schedule)
- `noxil.connectors.list` -> `{connectors:[{id,title,services,kind,source,bin?,setup,detected:"ready"|"needs-setup"|"unknown"}]}` (only connectors shipped in this build; detection is a local CLI check, never contacts the service)
- `noxil.update.check {channel?}` -> `{status:"up-to-date"}` | `{status:"available",version,url,sha256,notes}` | `{status:"unverified",reason}`. Only manifests that verify against the pinned key are ever reported; downgrades are refused. The app must check the artifact sha256 before installing.

## 7. Persistent memory (IMPLEMENTED: src/noxil/memory/store.ts, recall.ts, remember.ts; gateway handlers in src/gateway/server-methods/noxil.ts)
Explicit, per-user long-term memory. Complements the upstream memory-core plugin (agent auto-memory: dreaming, embeddings, `memory.search`/`memory.get`/`memory.status`); this module is the deterministic store the user and the UI own directly.
- Storage: SQLite + FTS5 via `node:sqlite` when the runtime provides it, JSON file fallback otherwise. Root: `<stateDir>/noxil/memory/`. Backend is reported by `noxil.memory.stats`.
- Scope: every method is scoped to the caller (`authenticatedUserId`; `local` on single-user gateways). Cross-scope reads are impossible by construction.
- Dedupe: `remember` with the same normalized text in a scope updates the existing record (confidence = max) instead of duplicating.
- `noxil.memory.remember {text, kind?, source?, confidence?, ttlSeconds?}` -> record + `{created}`. kind: `fact|preference|decision|event` (default `fact`); text max 4000 chars; confidence 0..1 (default 1); ttlSeconds positive int.
- `noxil.memory.recall {query, limit?, since?, kinds?, maxChars?}` -> `{items:[{id,kind,text,score,createdAt,updatedAt}]}`, plus `context` (bullet lines `- [kind] text`, whole lines only) when maxChars set (<=8000). Ranking: store rank x recency boost x frequency boost x confidence. Hits bump access counts.
- `noxil.memory.get {id}` / `noxil.memory.update {id, patch:{text?,kind?,confidence?,ttlSeconds?}}` / `noxil.memory.forget {id}` -> `{ok}`.
- `noxil.memory.list {cursor?, limit?, kinds?, since?}` -> `{items, total, nextCursor?}` (cursor = integer offset; limit default 50, max 200).
- `noxil.memory.stats` -> `{backend, scope, total, byKind}`.
- `noxil.memory.export` -> `{records}` (all scopes records of the caller; admin scope). `noxil.memory.import {records}` -> `{imported, updated}` (max 5000; dedupe by normalized text; admin scope).
- Errors: `{code:"INVALID_REQUEST", details:{code:"invalid_params"|"not_found"}}`; store open failure -> `UNAVAILABLE`.

## 8. Provider registry + smart model router (IMPLEMENTED: src/noxil/router/registry.ts, drivers.ts, router.ts; handlers in src/gateway/server-methods/noxil.ts)
Bring-your-own-keys model routing. Users register providers; each is classified by capability (text/image/video/audio) with per-capability model ids. The router picks the cheapest capable enabled provider (costTier 0 = local/free first) and falls back automatically on any failure, reporting every attempt.
- Secrets: `keyProvider` references a `noxil.keys.*` id in the device key manager. Keys are resolved at call time and never returned by any method.
- Drivers: `openai-compatible` (OpenAI, OpenRouter, Groq, Together, ...), `anthropic`, `gemini`, and local `ollama` (127.0.0.1:11434), `lmstudio` (127.0.0.1:1234), `llamacpp` (127.0.0.1:8080). Local drivers need no key and default costTier 0. Non-local require https baseUrl; http only on localhost.
- `noxil.providers.list` -> `{providers:[{id,label,driver,baseUrl?,keyProvider?,models,costTier,enabled,local,createdAt,updatedAt}]}`
- `noxil.providers.add {record}` / `noxil.providers.update {id, patch}` / `noxil.providers.remove {id}` -> `{ok}`. Validation errors: `INVALID_REQUEST` with details.code `invalid_params|not_found|conflict`.
- `noxil.providers.test {id}` -> `{ok, latencyMs, models?}` or `{ok:false, error, errorCode}` (models-list probe; one cheap call).
- `noxil.providers.detect` -> `{found:[{driver,baseUrl,models}]}` scans localhost for running local servers.
- `noxil.router.route {capability, provider?, maxCostTier?}` -> `{candidates:[{providerId,driver,model,costTier,local}]}` ordered cheapest-first (dry run, no calls).
- `noxil.router.complete {messages:[{role,content}] | prompt, provider?, maxCostTier?, maxTokens?}` -> `{content, model, providerId, usage?, attempts:[{providerId,model,ok,error?,errorCode?,latencyMs}]}`. Errors: `UNAVAILABLE` details.code `no_capable_provider|all_failed` (attempts included), `INVALID_REQUEST` for bad params.
- `noxil.router.generate {capability:"image"|"video"|"audio", prompt, provider?, size?}` -> `{images:[{b64?|url?}], providerId, model, attempts}`. Image works on openai-compatible endpoints; video/audio are declared slots: providers register the capability, calls return per-attempt `not_implemented` until a driver lands.
- Presets (46649445): `noxil.providers.presets` -> `{presets:[{id,label,driver,baseUrl?,keyProvider,capabilities,local?,note?}], custom}` — ~30 popular hosted providers (OpenAI, Anthropic, Google, xAI, Mistral, Groq, OpenRouter, DeepSeek, Together, Fireworks, Cerebras, SambaNova, DeepInfra, Novita, Cohere, Perplexity, HF Inference, Lambda, Nebius, Hyperbolic, Baseten, SiliconFlow, Zhipu, Moonshot, Dashscope, Qianfan, MiniMax, Higgsfield) + local Ollama/LM Studio/llama.cpp. `noxil.providers.addPreset {presetId}` registers it (key must be saved first under the preset's keyProvider id for hosted ones). The UI never asks for a URL.
- Custom provider (his explicit exception to the no-typing rule): `noxil.providers.add` with `{id, label, driver:"openai-compatible", baseUrl, keyProvider, models:{text:[modelId,...]}}` — any OpenAI-compatible endpoint; https required, http only on localhost. `models` is keyed by capability (`text|image|video|audio|embed`), each a non-empty-string array; `models:{text:[modelId]}` is the correct minimal shape (at least one capability with at least one model is required). The record shape is identical for preset-added providers (`noxil.providers.addPreset` seeds `models` as each preset capability mapped to `[]` until the user enables ids).
- `noxil.providers.listModels {id}` -> `{models:[live ids from the provider API], capabilities:[...], enabled}` (read). The provider APIs return flat id lists with no capability metadata, so per-model capability is unknowable from the wire; `capabilities` is the provider-level set = capabilities that have at least one enabled model in the record (from the preset table, or the keys of `models` for custom providers). The UI should offer every listed id under each of those capabilities, not parse capability out of id strings. `noxil.providers.setEnabledModels {id, models:{capability: [modelIds]}}` persists the enabled subset; the router only routes to enabled models (admin). This powers the providers-screen toggles.

## 9. RAG over user files (IMPLEMENTED: src/noxil/rag/chunk.ts, embed.ts, store.ts; handlers in src/gateway/server-methods/noxil.ts)
Retrieval over user-provided documents, per scope (user), fully local by default.
- Sources: `{id, title, origin:"text"|"file", path?, sizeBytes, chunkCount, embedder, createdAt, updatedAt}`. `origin:"file"` reads a path from the local machine; `origin:"text"` takes inline text. Re-adding the same title re-indexes in place (no duplicates). Per-scope limits via NOXIL_RAG_LIMITS (default: 50 sources, 2000 chunks/source, 2 MB text).
- Chunking: paragraph-aware, maxChars 1500 (min 200), overlap 150 chars, hard-splits oversized paragraphs. Stable sha1 chunk ids.
- Embeddings: two paths. (a) Free local path: `hashEmbed` (384-dim hashed token n-gram vectors, normalized, zero cost, zero network, embedder tag `"hash"`). (b) BYOK path: when the caller's default text provider supports `embed` capability, chunks are embedded via that provider (`openai-compatible` /v1/embeddings, `ollama` /api/embed, `gemini` embedContent; anthropic returns `not_implemented` and the source is indexed with the hash path instead). The stored `embedder` tag is `<providerId>:<model>`.
- Embedder mixing: vectors from different embedders are never compared. Query only searches chunks whose embedder tag matches the active one; a source indexed with a different embedder than the current query path is invisible (returns `embedder` in stats so the UI can show it).
- `noxil.rag.addSource {title, text?, path?, origin?}` -> `{source}` (admin). Text max 2 MB. Errors: `INVALID_REQUEST` details.code `invalid_params|too_large|embed_failed`, `UNAVAILABLE` for unreadable files.
- `noxil.rag.listSources` -> `{sources}` (read). `noxil.rag.removeSource {id}` -> `{ok}` (admin; removes chunks too).
- `noxil.rag.query {query, limit?, sourceId?}` -> `{hits:[{score, source:{id,title}, chunk:{id,index,text}}]}` (read). limit default 8, max 50. Vectors never leave the store. Empty result if the scope has no chunks under the active embedder.
- `noxil.rag.stats` -> `{sources, chunks, bytes, embedders:["hash"|"<provider>:<model>"]}` (read).

## 10. Response cache (IMPLEMENTED: src/noxil/cache/store.ts; wired into noxil.router.complete)
Transparent completion cache, per user scope, keyed on sha256(capability + ordered candidate provider:model list + normalized request). A provider/model config change changes the candidate list and therefore the key, so stale answers across config edits cannot collide.
- `noxil.router.complete` gains optional param `cache` (default true). `cache:false` skips both lookup and store. Cache hits return `{content, model, providerId, usage?, cached:true, attempts:[]}` (no provider calls made).
- Only successful non-empty text completions are stored. Oversized responses (>200 KB) are never cached.
- TTL + LRU: NOXIL_CACHE_LIMITS env `{"maxEntries":1000,"ttlSeconds":86400,"maxResponseChars":200000}`. Expired entries are dropped lazily on read; eviction drops least-recently-used.
- `noxil.cache.stats` -> `{entries, totalHits, bytes, ttlSeconds, maxEntries}` (read).
- `noxil.cache.clear` -> `{ok, removed}` (admin; clears the caller scope).

## 11. Evals (IMPLEMENTED: src/noxil/evals/store.ts, runner.ts; handlers in src/gateway/server-methods/noxil.ts)
User-defined regression suites run through the live router. Every case is a real provider call (costs the user's keys/quota); the UI should say so on the Run button.
- Suite: `{id, name, cases:[{id, name, input, expect:{contains?, notContains?, regex?}}]}`. `contains`/`notContains` are substring lists, `regex` is a JS regex source tested against the completion. A case with no expect block only checks that a completion arrives.
- Same suite name replaces in place (like RAG sources). Limits: NOXIL_EVAL_LIMITS `{"maxSuites":50,"maxCases":100,"maxRunsKept":20,"maxInputChars":20000}`.
- `noxil.evals.addSuite {name, cases}` -> `{suite}` (admin). Validation errors: `INVALID_REQUEST` details.code `invalid_params|too_large`.
- `noxil.evals.listSuites` -> `{suites}` (read). `noxil.evals.removeSuite {suiteId|name}` -> `{ok}` (admin; also drops its run history).
- `noxil.evals.run {suiteId|name, provider?, maxCostTier?}` -> `{run}` (admin). Runs the suite through `noxil.router.complete`'s routing (respects optional provider/cost pin; bypasses the response cache). A provider failure fails that case with `error` recorded and the run continues.
- Run: `{id, suiteId, suiteName, providerId?, model?, passed, failed, total, passRate, results:[{caseId, name, pass, failures[], latencyMs, content (2000-char snip), error?}], startedAt, finishedAt}`. History kept per scope, newest first, capped at maxRunsKept.
- `noxil.evals.listRuns {suiteId?}` -> `{runs}` (metadata only, no results arrays) (read). `noxil.evals.getRun {runId}` -> `{run}` (full results) (read).

## 12. API-key service connectors (IMPLEMENTED: src/noxil/connectors/registry.ts, state.ts, verify.ts; handlers in src/gateway/server-methods/noxil.ts)
Pick-from-catalog connectors (46605062): the user only pastes a token (saved via `noxil.keys.save` under the connector's `keyProvider` id, same ids as the frontend tiles: telegram, github, google-drive, firebase, cloudflare, supabase, linear, vercel, higgsfield, huggingface, whatsapp). Connect verifies live and records per-scope state.
- `noxil.connectors.catalog` -> `{connectors:[{id,title,services,keyProvider,extraFields?,supports,notes?,connection}]}`. `extraFields` items are objects, exactly `{key:string, label:string, required:boolean}` (e.g. Supabase: `{key:"projectUrl", label:"Project URL (https://<ref>.supabase.co)", required:true}`) — never plain strings. Catalog fields drive the UI: `extraFields` (Supabase needs projectUrl), `notes` (neutral info such as Firebase's partial verification). `connection` is `{status:"connected"|"error", verifiedAt, detail}` or null. WhatsApp was removed entirely (46636170): Telegram is the only chat channel. Higgsfield is a generation PROVIDER (46635463), see the preset table in section 8.
- `noxil.connectors.connect {id, extra?}` -> `{connected:true, connection}` or `{connected:false, error}` (admin). Reads the token from the key manager, runs one cheap live verify (Telegram getMe, GitHub /user, Drive about, Cloudflare token verify, Supabase auth health, Linear viewer query, Vercel /v2/user, HF whoami-v2). Errors: `INVALID_REQUEST` details.code `auth` (no key saved) / `invalid_params` / `not_found`; `UNAVAILABLE` on network failure. A failed verify still records status `error` with detail so the UI can show it.
- `noxil.connectors.disconnect {id}` -> `{ok}` (admin). Clears connection state; the token stays in the key manager (remove it separately via keys).
- `noxil.connectors.status` -> `{connections}` (read). `noxil.connectors.test {id}` -> `{ok, detail}` (read; re-verifies live using the saved key + stored extras).
- Honesty gates: Firebase verify checks service-account JSON shape only (product access unverified, detail says so).

## 13. Bounded autonomy (IMPLEMENTED: src/noxil/autonomy/cron.ts, store.ts; handlers in src/gateway/server-methods/noxil.ts)
Standing tasks on cron with per-task permission levels and a mandatory approval gate (user spec 46589398). Trust-network/assistant-to-assistant is OUT.
- Task: `{id, name, cron, prompt, level, enabled, createdAt, updatedAt, lastRunAt?, nextRunAt?, lastResult?}`. cron is 5-field local time (supports `* , - /`, numbers, JAN-DEC and SUN-SAT names; dom/dow both restricted = OR, standard cron semantics).
- Levels: `read-only` (no actions), `act-local` (on-machine actions), `act-external` (anything off-machine or on an account — messages, posts, API writes, purchases). act-external NEVER runs without approval: `noxil.autonomy.runNow {id, approvalId}` consumes an approved one-shot approval (deleted on use, replay-proof); `noxil.autonomy.tick` skips act-external tasks and raises a pending approval instead.
- `noxil.autonomy.addTask {name, cron, prompt, level}` -> `{task}` with computed nextRunAt. `noxil.autonomy.listTasks` / `noxil.autonomy.updateTask {id, patch}` / `noxil.autonomy.removeTask {id}`. Limits: NOXIL_AUTONOMY_LIMITS `{"maxTasks":50,"maxPendingApprovals":100,"auditKeep":5000}`.
- `noxil.autonomy.tick` -> `{ran:[names], awaitingApproval:[names]}`: the app calls this on a timer; it runs due read-only/act-local tasks through the router and queues approvals for act-external ones.
- Approvals: `noxil.autonomy.requestApproval {taskId, action?, detail?}` -> `{approval}`; `noxil.autonomy.listApprovals {status?}`; `noxil.autonomy.approve {approvalId}` / `noxil.autonomy.deny {approvalId}`. Errors: `INVALID_REQUEST` details.code `not_found|invalid_params|approval_required|too_large`.
- Audit: `noxil.autonomy.audit {limit?}` -> `{events:[{ts, actor, taskId?, event, detail, approvalId?}]}` — append-only JSONL covering task lifecycle, approval flow and every run.

## 14. Usage + cost metering (IMPLEMENTED: src/noxil/usage/pricing.ts, store.ts; wired into noxil.router.complete)
Noxil is a pure runner: provider costs are always on the customer's own key/account. Metering is transparency, never billing (46632133).
- Every non-cached `noxil.router.complete` records into per-scope counters `{providerId, model, requests, inputTokens, outputTokens, costUsd|null, pricedRequests, unpricedRequests, firstSeenAt, updatedAt}`. Local providers (costTier 0) count as free. Models with no known price count requests/tokens but no cost (`unpricedRequests`). Cache hits record nothing (no provider call).
- Estimates come from a shipped price table (USD per 1M tokens, longest model-prefix match, source-dated 2026-12-02 — list prices drift, treat as approximate). Users correct any entry via `noxil.usage.setPrice`; overrides beat defaults.
- `noxil.usage.counters` -> `{counters, totals:{requests,inputTokens,outputTokens,costUsd|null,providers}}` (read).
- `noxil.usage.estimate {providerId, model, inputTokens, outputTokens}` -> `{costUsd, priced:true, price?}` or `{costUsd:null, priced:false}`; local providers -> `{costUsd:0, priced:true, free:true}` (read). Pre-flight check for the UI.
- `noxil.usage.prices` -> `{tableDate: "2026-12-02", defaults: ModelPrice[], overrides: ModelPrice[]}` where `ModelPrice = {providerId, modelPrefix, inputPer1M, outputPer1M, note?}` (USD per 1M tokens) (read). The price form prefills from `defaults`; entries the user set appear in `overrides` and win over defaults with the same providerId+modelPrefix. `noxil.usage.setPrice {providerId, modelPrefix, inputPer1M, outputPer1M}` -> `{ok}` (admin). `noxil.usage.reset` -> `{ok, removed}` (admin; clears counters, keeps price overrides).

## API stability
This document is the public contract for first-party and third-party clients, including the future Noxil mobile app (46639340). Breaking changes to any method listed here are a real cost: they are called out explicitly in commit messages and this file keeps prior shapes until clients migrate.

## 15. Local-model stack (IMPLEMENTED: src/noxil/engines/, src/noxil/models/; handlers in src/gateway/server-methods/noxil.ts)
Bundled engines as first-class router drivers (46619622), hardware-aware curated model store (46615669), full llama.cpp settings (46616652), format+engine tagged entries (46623683).
- `noxil.hardware.probe` / `noxil.hardware.status` -> `{cpu:{model,cores}, ramBytes, gpus:[{vendor,name,vramBytes,driver:"cuda"|"vulkan"}], backends:["cuda"|"vulkan"|"cpu"], probedAt}` (read). Probes nvidia-smi (CUDA) and vulkaninfo (Vulkan); never throws; cpu backend always present.
- `noxil.models.catalog {capability?}` -> `{models:[ModelStoreEntry & {fit, installed}], hardware}` ranked by fit (read). Entry: `{id,name,repoId,file?,capability,format:"gguf"|"safetensors"|"onnx"|"diffusers",engine:"llamacpp"|"stable-diffusion.cpp"|"piper"|"xtts"|"video-diffusers",params?,quantization?,sizeBytes,minRamBytes,minVramBytes,curated}`; fit: `{verdict:"runs-well"|"runs-tight"|"too-big"|"unknown-hardware", score, reason}`.
- `noxil.models.search {query}` -> live HF hub search (gguf filter, ranked by downloads; uses the huggingface key when saved) (read).
- `noxil.models.install {id}` -> downloads a curated entry from HF resolve to NOXIL_MODELS_DIR (admin; up to 30 min for multi-GB). `noxil.models.listInstalls` / `noxil.models.remove {id}` (deletes the file).
- Long-running calls: the gateway client default request timeout is 30s (`DEFAULT_GATEWAY_REQUEST_TIMEOUT_MS`, packages/gateway-client). Any call that can exceed it — `noxil.models.install` (multi-GB), `noxil.engines.start` on first binary fetch — must pass a per-request `timeoutMs` in the request options (e.g. `{timeoutMs: 1_800_000}` for install; `timeoutMs: null` disables the timer entirely). This is a client-side option, no server change; the handler keeps running server-side regardless of client timeout.
- `noxil.engines.start {modelPath|modelId, settings?}` -> starts the bundled llama-server (full settings surface: contextSize, threads, gpuLayers, temperature, topP/topK/minP, repeat/presence/frequency penalties, mirostat set, seed, maxPredict, flashAttention, cacheTypeK/V, RoPE, ctxShift, parallelSlots, contBatching; unknown keys and out-of-range values rejected) and registers provider `llamacpp-local` in the router registry (costTier 0) so routing/fallback treat it like any provider (admin). Errors: `UNAVAILABLE` details.code `not_available` (binary missing), `failed` (startup timeout/crash); `INVALID_REQUEST` details.code `invalid_params|not_found`.
- `noxil.engines.stop` -> stops the server and disables the provider (admin).
### engines.start settings schema (exact, from src/noxil/engines/settings.ts)
Every key optional; omit = engine default. Unknown keys rejected with `INVALID_REQUEST` `invalid_params`. Integers must be exact integers (1.5 rejected).
| key | type | range / values | llama-server flag |
| --- | --- | --- | --- |
| contextSize | int | [1, 2000000] | -c |
| threads | int | [1, 512] | -t |
| threadsBatch | int | [1, 512] | -tb |
| gpuLayers | int | [0, 999] (0 = CPU only, 999 = all) | -ngl |
| mainGpu | int | [0, 64] | -mg |
| tensorSplit | string | max 100 chars, e.g. "3,1" | -ts |
| batchSize | int | [1, 65536] | -b |
| ubatchSize | int | [1, 65536] | -ub |
| temperature | number | [0, 5] | --temp |
| topP | number | [0, 1] | --top-p |
| topK | int | [-1, 1000] | --top-k |
| minP | number | [0, 1] | --min-p |
| typicalP | number | [0, 1] | --typical |
| repeatPenalty | number | [0, 3] | --repeat-penalty |
| repeatLastN | int | [-1, 4096] | --repeat-last-n |
| presencePenalty | number | [-2, 2] | --presence-penalty |
| frequencyPenalty | number | [-2, 2] | --frequency-penalty |
| mirostat | enum int | 0 | 1 | 2 (0 = off) | --mirostat |
| mirostatTau | number | [0, 10] | --mirostat-tau |
| mirostatEta | number | [0, 1] | --mirostat-eta |
| seed | int | [-1, 2147483648] (-1 = random) | --seed |
| maxPredict | int | [-1, 1000000] | -n |
| flashAttention | boolean | | -fa |
| noMmap | boolean | | --no-mmap |
| mlock | boolean | | --mlock |
| cacheTypeK | string | max 100 chars; llama.cpp quantization types: f32, f16, bf16, q8_0, q4_0, q4_1, iq4_nl, q5_0, q5_1 | --cache-type-k |
| cacheTypeV | string | same values as cacheTypeK | --cache-type-v |
| ropeScaling | string | max 100 chars; llama.cpp values: none, linear, yarn | --rope-scaling |
| ropeFreqBase | number | [0, 10000000] | --rope-freq-base |
| ropeFreqScale | number | [0, 100] | --rope-freq-scale |
| ctxShift | boolean | default on; false emits --no-context-shift | --context-shift |
| parallelSlots | int | [1, 64] | -np |
| contBatching | boolean | | --cont-batching |
Note: cacheTypeK/cacheTypeV/ropeScaling are validated as short strings only (the accepted value list is llama.cpp's, and llama-server rejects bad values at startup); all numeric keys are range-validated by Noxil before spawn.

 `noxil.engines.status` -> `{llamacpp:{running,pid?,modelPath?,settings?,startedAt?,healthy,baseUrl,defaults}}` (read).
- Settings defaults (for the settings screen's changed-detection): `defaults` is exactly `{ctxShift:true, contBatching:false, gpuLayers:0}` — the only keys where Noxil itself defines a behavior. EVERY other key omitted = llama.cpp's own compiled default, which varies by build and model and is not knowable server-side. UI rule: compare against `defaults` for those three keys; for everything else, "changed" = dirty tracking of fields the user touched, not value-comparison against a guessed llama.cpp default. Never hardcode llama.cpp defaults (temp 0.8, topK 40...) into the UI — they drift between llama.cpp releases.

## 16. QR pairing for first-party clients (IMPLEMENTED: src/noxil/pairing/; part of the stable contract, 46654343)
The desktop UI issues a short-lived setup code; the Android app scans a QR and redeems it for a long-lived device credential.
- `noxil.pairing.issueCode {address?, ttlSeconds?}` -> `{code, expiresAt, qrPayload}` (admin). `address` = the gateway URL the phone can reach (ws(s) or http(s)); defaults to NOXIL_GATEWAY_PUBLIC_URL. ttlSeconds default 300. Codes are single-use, in-memory only, never persisted. `qrPayload` is the exact string to encode in the QR: `{"v":1,"type":"noxil-pair","url":<address>,"code":<code>,"exp":<expiresAt>}`.
- `noxil.pairing.redeem {code, label?}` -> `{deviceToken, address, deviceId}` (operator.write — this exchange is reachable during setup; the code itself is the bootstrap credential). The device token (`noxil_dev_...`) is returned ONCE; only its sha256 is stored. The app then connects to `address` with the device token as its credential.
- `noxil.pairing.listDevices` -> `{devices:[{id,label,createdAt,lastSeenAt?,revokedAt?}]}` (read; hashes never listed). `noxil.pairing.revokeDevice {id}` -> `{ok}` (admin).
- Errors: `INVALID_REQUEST` details.code `invalid_params|not_found|expired`.

## 17. Chat channel: Telegram (IMPLEMENTED wiring: src/noxil/channels/; bot runtime is the upstream channel plugin)
Telegram is the only chat channel (46636170; WhatsApp removed). The upstream plugin runs the bot; it takes the token from `TELEGRAM_BOT_TOKEN` or `channels.telegram.botToken`. Noxil's wiring layer owns which key-manager id supplies it.
Intended pairing with section 12 connectors (for the Telegram card): the connector and the channel are two layers of the same thing. `noxil.connectors.connect {id:"telegram", ...}` saves/verifies the bot token in the key manager (the credential). `noxil.channels.enable` activates the bot by wiring that saved key into the launcher env handoff (the on/off switch). `noxil.channels.status` is the toggle's state source; `noxil.channels.disable` turns it off. UI flow: connect (save key) once via the connector, then the toggle calls channels.enable/disable. A Telegram card that only calls connectors.connect saves the key but never starts the bot.
- `noxil.channels.status` -> `{telegram:{enabled, keyProvider, enabledAt?, keySaved}}` (read).
- `noxil.channels.enable {channel?:"telegram", keyProvider?}` -> verifies the saved bot token live (getMe), then records the wiring -> `{telegram, bot, restartRequired:true}` (admin). `restartRequired` is literal: the desktop launcher resolves the key id and passes `TELEGRAM_BOT_TOKEN` when it spawns the gateway, so the channel goes live on next gateway start. Errors: `INVALID_REQUEST` details.code `auth` (no token saved / token rejected).
- `noxil.channels.disable` -> `{ok, restartRequired:true}` (admin). The token stays in the key manager.

Desktop launcher side (IMPLEMENTED: src/noxil/channels/launcher-env.ts): before spawning the gateway the launcher calls `resolveChannelEnv({channelsDir, resolveKey})`, which returns `{env:{TELEGRAM_BOT_TOKEN}}` only when Telegram is enabled and the saved key is present and well-formed; otherwise `{env:{}, skipped:"disabled"|"no-key-ref"|"key-missing"|"key-error"}`. The token is never written to disk or logged.

## 17b. Sandbox screen state (IMPLEMENTED: src/noxil/sandbox/status.ts)
- `noxil.sandbox.status` -> `{available, docker:{state:"ready"|"not-installed"|"daemon-down"|"unknown", version?}, config:{mode:"off"|"non-main"|"all", backend|null, workspaceAccess|null}, state:"unavailable"|"off"|"active", hint?}` (read). Read-only: it reports whether the upstream agent sandbox (`agents.defaults.sandbox`) can run here; changing mode goes through `config.patch`, isolated environments through `environments.*`. FREE by owner decision (Hani, 54819076): no license gate, never locked by the backend; the frontend must remove `sandbox` from its locked list.

## 17c. Payment approvals (IMPLEMENTED: src/noxil/payments/; guard runs in src/gateway/server-methods.ts before dispatch)
Hani's rule: no spending by default. Any `computer.invoke` `computer.act` that types a Luhn-valid card number, touches a card field label (cvv, expiry, card number, iban...) or clicks/types a purchase label (pay, place order, checkout, subscribe, donate; Arabic equivalents) is refused with `FORBIDDEN` details `{code:"payment_approval_required", approvalId}` until the user approves that exact action. There is no setting that disables this guard.
- `noxil.payments.pending` -> `{pending:[{id,signal,sample,createdAt}]}` (read). Show these as "Allow this payment action?" cards.
- `noxil.payments.approve {id}` -> `{ok,id,expiresInMs}` (admin). One use, valid 10 minutes; the agent's retry of the identical action passes once. `noxil.payments.deny {id}` -> `{ok,id}` (admin); the same action then fails with `payment_denied`.
- Detection is by string content, so it can raise a false positive (one extra tap); it cannot see a plain pixel click with no label, so UI and agent prompts must still route purchases through labelled elements.

## 17d. ELITE AI (IMPLEMENTED: src/noxil/elite/; ordering hook in src/noxil/router/router.ts)
Free, no lock, no hosted cost: best-model routing over the user's own provider keys. When on, text routing tries providers in the user's priority list first, then the rest strongest-first (higher costTier), and falls through to the next provider on any error or rate limit; attempts are reported as before. When off the router keeps cheapest-first.
- `noxil.elite.get` -> `{enabled, priority:[providerId], unknownProviders:[providerId]}` (read).
- `noxil.elite.set {enabled:boolean, priority?:[providerId]}` -> `{enabled, priority}` (admin; max 32, no duplicates).
Applies to everything that goes through `routerDeps()` (router.complete, tasks, evals). Per-agent model chains remain `noxil.fallbacks.*`.

## 18. Coding workspace file ops (IMPLEMENTED: src/noxil/workspace/ops.ts; handlers in src/gateway/server-methods/noxil.ts)
Confined file operations inside one agent's workspace directory. Every path is relative POSIX-style; `..`, absolute paths and symlinked components are rejected. Root = the agent's workspace dir (`agentId` param, default = configured default agent).
- `noxil.workspace.tree {agentId?, path?, depth?}` -> `{entries:[{path,name,kind,size?,updatedAtMs?}], truncated}` (read; max 5000 entries; node_modules and .git skipped).
- `noxil.workspace.read {agentId?, path}` -> `{path, content, hash, size, updatedAtMs}` (read; text only, max 2 MB).
- `noxil.workspace.search {agentId?, query, limit?}` -> `{hits:[{path,line,text}], truncated}` (read).
- `noxil.workspace.write {agentId?, path, content, expectedHash?}` -> `{path, hash, size, created}` (admin; expectedHash mismatches fail with `conflict`, so an editor never overwrites agent changes).
- `noxil.workspace.mkdir {path}` -> `{path}`; `noxil.workspace.rename {from, to}` -> `{from, to}`; `noxil.workspace.delete {path}` -> `{path, removed:"file"|"directory"}` (admin).
- Errors: `INVALID_REQUEST` details.code `invalid_path|outside_root|not_found|exists|conflict|too_large|not_text|protected|bad_request`.
## 19. Methods behind the new screens (UPSTREAM/PLUGIN surfaces the UI consumes; documented before the screens land)
These are not `noxil.*` methods. They are registered by bundled plugins or the upstream gateway and are listed here so the research, browser, voice and fallback screens code against one contract. Shapes verified against the sources cited per row.

### 19.1 Research screen: deep-research plugin (bundled, default on; extensions/deep-research/)
Methods `deep-research.view.v1.{list,read,start,cancel,resume}` (registered at plugin load; src/view-api.ts). Hard requirements, all five actions:
- Scope `operator.write` — the current native session gate admits only write-scoped handlers, including the pure reads (list/read). A read-only token cannot drive this screen.
- An admitted chat session with the `deep_research` tool policy (`sessionAccess: {mode:"write", requiredTool:"deep_research"}`). The screen is per-conversation: it operates on the chat session it is mounted in.
Params and results:
- `list {sessionKey, agentId?}` -> `{version:1, sessionId, incarnation, jobs:[{jobId,title,state,phase,summary,createdAt,counts?}]}`. `incarnation` is an opaque selector fencing the current conversation (covers replacements that keep sessionId); it is REQUIRED for start/cancel/resume and a stale value is rejected.
- `read {sessionKey, agentId?, jobId}` -> `{version:1, sessionId, incarnation, job}` where job = `{version:1, jobId, question, title, state, phase, summary, createdAt, updatedAt, cancelRequested, actions:["cancel"?,"resume"?], counts?, sources:[{id,title,url,provenance:"supplied-document"|"retrieved-text"|"provider-cited",retrievalStatus,retrievedAt?,excerpt?}], findings[], gaps[], limitations[], report?, citations:[{sourceId,startByte,endByte}], revision}`. Unknown counts are ABSENT, not zero. `revision` is a content hash — cheap change detection for polling.
- `start {sessionKey, agentId?, incarnation, request, idempotencyKey}` -> same envelope with the accepted job. `request`: `{question (required, <=8000), engine?:"portable"|"google", model?, requiredAuthMode?:"oauth", output?, asOf?, sources?:{web?, urls?(<=20), allowDomains?, denyDomains?, documents?(<=10 x {title,text<=20000})}, budget?:{modelCalls?, searches?, fetches?, durationMs?, parallelism?}}`. Reuse the idempotencyKey across retries; a repeated key with a different request is rejected. Start errors: `INVALID_REQUEST` with `details.code:"RESEARCH_START_REJECTED"` (also covers the stale-incarnation case "Conversation changed. Refresh research before acting."). Transient `UNAVAILABLE` ("Research service is starting. Retry shortly.") is retryable.
- `cancel {sessionKey, agentId?, jobId, incarnation}` / `resume {...same}` -> updated job. Cancellation intent is recorded (cancelRequested) even when the job cannot stop mid-call.
- Live updates: gateway event `plugin.deep-research.changed`; re-`list` on it. Jobs, receipts and results are retained 7 days.
- Citations: byte ranges over the report's UTF-8 bytes, startByte inclusive / endByte exclusive, never UTF-16 indices. `provider-cited` sources were not fetched locally; keep their attribution distinct in the UI.
- Behaviour the screen must surface honestly: supplying documents disables public web search unless `sources.web:true`; retained corpus cap 60,000 UTF-8 bytes; failed branches / invalid citations / no evidence produce an explicit partial result, never a fabricated complete one; token totals are observational, not a hard budget; the feature never falls back to another provider or account.

### 19.2 Browser screen (plugins extensions/browser, cua-computer; schema/computer.ts)
- `computer.status` (read). `computer.invoke {command:"screen.snapshot"|"computer.act", generation, idempotencyKey, ...}` — `generation` fences against stale screenshots, `idempotencyKey` makes act retries safe. When `NOXIL_FEATURE_GATING=1`, `computer.invoke` is a locked write (feature `browser-agents`, section 1/2); `computer.status` stays free.
- `desktop.observe`, `desktop.launch`, `desktop.release` for managed desktop sessions.
- PAYMENTS: no approval gate exists today. Verified 2026-12-02 against the sources: `classifyRisk` (extensions/cua-computer/index.ts:65-93) rates clicks/typing (browser_click, browser_type, click, type, key) as "ordinary" input; HIGH_RISK_FAMILIES (index.ts:20-31) is only kill_app, browser_navigate, browser_download, browser_set_input_files, start_recording, replay_trajectory, escalate_scope. The policy `handle` (index.ts:95-104) never calls `context.approvals.request` — for any risk level — and the dispatch gate (src/gateway/node-invoke-plugin-policy.ts dispatchNode) denies only on pairing/plugin changes, command-allowlist revocation or timeout. The approval runtime (src/gateway/node-invoke-plugin-approval.ts) is plumbed into the policy context but only extensions/file-transfer and extensions/codex ever call it; exec.approvals.* covers shell exec, not computer acts. So an agent CAN complete a purchase autonomously. The Browser screen and any marketing must NEVER be described as "safe for payments"; a payment approval gate is an open owner decision (recommended safety feature).

### 19.3 Voice screen (upstream talk/tts surface)
- Voice assistant: `talk.client.create/say/transcript/steer/close`, `talk.session.create/appendAudio/close`, `talk.speak`, `talk.catalog`, `talk.config`, `talk.mode`, `talk.voice.get/set`, `voicewake.get/set`.
- Text to speech: `tts.status`, `tts.providers`, `tts.convert`, `tts.speak`, `tts.setProvider`, `tts.setPersona`, `tts.enable`, `tts.disable`. Local speech options ship bundled (extensions/tts-local-cli, onnx, llama-cpp, ollama).
- Meetings: `transcripts.list/get/summarize/export/status` (plugins google-meet, zoom-meetings, teams-meetings).

### 19.4 Model fallback chain: `noxil.fallbacks.*` (IMPLEMENTED: src/noxil/fallbacks/; handlers in src/gateway/server-methods/noxil.ts)
Corrected contract (the earlier draft of this section was wrong): `agents.list` RETURNS per-agent `model:{primary?, fallbacks?[]}`, but upstream `agents.update` takes only `model` as a string or null (schema/agents-models-skills.ts AgentsUpdateParamsSchema) — the object form is NOT accepted there. The chain is written through these Noxil methods instead, server-side via `mutateConfigFileWithRetry` (no client base-hash, no roster-index fragility).
- `noxil.fallbacks.get {agentId}` -> `{agentId, primary, fallbacks[]}` (read). Effective chain: the agent's own model override, else `agents.defaults.model`. `primary:null` + `fallbacks:[]` when nothing is configured. Errors: `INVALID_REQUEST` details.code `invalid_params|not_found`.
- `noxil.fallbacks.set {agentId, primary, fallbacks[]}` -> `{agentId, primary, fallbacks[]}` (the full new chain) (admin, matching config.patch). Validation: every id must be `provider/model` form (max 512 chars), no empty strings, no duplicates inside fallbacks, primary must not repeat in fallbacks, at most 16 fallbacks. Errors: `INVALID_REQUEST` details.code `invalid_params|not_found`; `UNAVAILABLE` on config write failure.
- `noxil.fallbacks.test {agentId, timeoutMs?}` -> `{agentId, results:[{id, ok, error?, ms}]}` (admin, matching models.probe). Probes primary then each fallback IN CHAIN ORDER through the same auth-probe engine as `models.probe`; `error` is plain words for the UI row ("Authentication failed.", "The provider rate limit was reached.", ...). A failed entry is a row, never a gateway error. timeoutMs default 20000, clamped 5000..60000.
- Per-chat override is separate and unchanged: `sessions.patch {model}`; `model:null` = follow routing (the chain above); `sessions.create` also takes `model`. The fallback screen edits agent defaults via `noxil.fallbacks.set`; the chat model picker is per session.
- LIVE CALLS WARNING: `noxil.fallbacks.test` makes real requests to each provider in the chain using the user's own API keys (it can use quota or incur provider charges). It must stay user-triggered (an explicit "Test" button press) and must NEVER run automatically (not on screen load, on save, on a timer, or in the background).
- Known limits of `noxil.fallbacks.set`: (a) if the agent's `model` was a plain string, set replaces it with the object form `{primary, fallbacks}` (the string is not preserved separately); (b) auth-profile suffixes on model strings (e.g. `provider/model@profile`) are not parsed or handled specially: they are treated as part of the id and validated only as `provider/model` text, so the UI must not offer them.

### 19.5 Overview screen KPI sources (all reads)
KPI numbers come from the gateway, never sample values: `health` + `status` (gateway up/down card), `usage.status` / `usage.cost` (upstream usage counters) and `noxil.usage.counters` totals (section 14: requests, tokens, costUsd, providers) for the metering KPIs, `system.info` for version/platform. Recent-activity rows come from the session/history surfaces (`chat.history` per session); an empty day is the honest "Nothing yet today" state.

### 19.6 Paywall note (split not final)
The design spec (docs/design/SCREEN-STATES.md section 3) lists a locked set for the $19 tier: autopilot, research, memory, voice, meetings, sandbox, fallback (sandbox was later made FREE by the owner, see 17b). Backend enforcement today covers only `cron.*` (scheduled-tasks) and `computer.invoke` (browser-agents) in `src/noxil/gate.ts` — the methods behind research, voice, meetings, memory, fallback and autopilot (sessions.goal.update) are NOT gated yet, even with `NOXIL_FEATURE_GATING=1`. The free/paid split is an owner decision routed through the manager; until it lands, the UI must not claim a screen is "locked by the backend". Per section 1 the frontend shows locks only while `noxil.license.status` returns `gating:true`; even then, only `cron.*` and `computer.invoke` are actually enforced until the split lands.

## 17e. One-time notices

- `noxil.notices.list` (operator.read) returns `{ notices: [{ id, text }] }` for notices not yet dismissed.
- `noxil.notices.dismiss` `{ id }` (operator.write) returns `{ ok: true, id }`, or `not_found` for an unknown id. A dismissed notice never comes back.
- Notices live in `<state dir>/notices.json`. Today there is one: id `legacy-state-copy`, text "We copied your old OpenClaw data. The original is still there.", saved once when the first-run copy of `~/.openclaw` into `~/.noxil` happens. Nothing is saved when `~/.noxil` already exists.
