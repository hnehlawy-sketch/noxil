# Noxil: feature to backend method map (verified against the method registry)

Rule used here: a method is listed only if its name exists in `src/gateway/methods/core-descriptors*.ts` or is registered by a bundled extension. Names are checked by `src/noxil/features-map.test.ts`. Parameter shapes live in `packages/gateway-protocol/src/schema/*` (file named per row). "Existing" = already in the repo from upstream. "Noxil" = added by the Noxil backend. Nothing here needs a paid service. None of it has been run against a live gateway (the full build does not fit the 2 GB build box); see the report for what was run.

## Chat features
| Feature | Backend | Source of truth |
|---|---|---|
| Send / abort / history | `chat.send`, `chat.abort`, `chat.history`, `chat.message.get` | schema/logs-chat.ts |
| Live streaming of answers | event stream with states `status`, `delta` (`deltaText`, `replace`), `final`, `aborted`, `error` | ChatEventSchema in schema/logs-chat.ts |
| Thinking / reasoning level | `sessions.patch` fields `thinkingLevel`, `reasoningLevel`, `verboseLevel`, `traceLevel` | schema/sessions-patch.ts |
| Tool-call display | activity items (`phase` start/update/end, `title`, `status`, `toolCallId`, `error`, `summary`) and `chat.toolTitles` for readable titles | schema/logs-chat.ts |
| Model picker per chat | `models.list`, then `sessions.patch` field `model` (null = follow routing); `sessions.create` also takes `model` | schema/sessions-patch.ts, sessions-create.ts |
| Model fallback chain (per agent) | `noxil.fallbacks.get`, `noxil.fallbacks.set`, `noxil.fallbacks.test` (Noxil) for reads/writes/live probes; `agents.list` returns `model.primary`/`model.fallbacks`, but upstream `agents.update` takes only a model string or null | docs/noxil-api.md section 19.4 |
| Provider keys | `noxil.keys.list/save/test/remove`, `models.authSetApiKey`, `models.authStatus`, `models.probe` | schema/models-auth.ts |
| Usage and cost | `usage.status`, `usage.cost` | |

## Agents, goals, autopilot
| Feature | Backend | Notes |
|---|---|---|
| Agents CRUD | `agents.list`, `agents.create`, `agents.update`, `agents.delete`, `agents.files.list/get/set` | schema/agents-create.ts |
| Goal (autopilot) control | `sessions.goal.update` (actions replace, edit, pause, resume, complete, block), `sessions.goal.clear` | Goals are STARTED by the `/goal` chat command (src/auto-reply/reply/commands-goal.ts). There is no start method. Statuses: active, paused, blocked, usage_limited, budget_limited, complete. schema/sessions-goal.ts |
| Scheduled automations | `cron.add`, `cron.update`, `cron.run`, `cron.bind` | schema/cron.ts |
| Workflow templates | `noxil.templates.list`, `noxil.templates.instantiate` (Noxil) | returns ready `cron.add` params |
| Task suggestions | `taskSuggestions.list`, `taskSuggestions.create`, `taskSuggestions.accept`, `taskSuggestions.dismiss` | |

## Memory
`memory.search`, `memory.get`, `memory.status`, `memory.search.owner`, `doctor.memory.status`, `doctor.memory.dreamDiary`. Bundled engines: extensions/memory-core, memory-lancedb, memory-wiki.

## Deep research
Bundled plugin `deep-research` (default on). Gateway view methods registered by the plugin: `deep-research.view.v1.list`, `deep-research.view.v1.read`, `deep-research.view.v1.start`, `deep-research.view.v1.cancel`, `deep-research.view.v1.resume`. All five actions need `operator.write` (the session gate admits only write-scoped handlers, reads included), an admitted chat session with the `deep_research` tool policy, and the opaque incarnation returned by `list` for start/cancel/resume. Live updates arrive as the `plugin.deep-research.changed` gateway event. Exact param/result shapes: docs/noxil-api.md section 19.1 (see extensions/deep-research/README.md for behaviour). Uses the user's own model keys and `web_search`/`web_fetch`.

## Browser agent and computer use
`computer.status`, `computer.invoke` (commands `screen.snapshot`, `computer.act`; needs `generation` and `idempotencyKey`), `desktop.observe`, `desktop.launch`, `desktop.release`. Plugins: extensions/browser, cua-computer. schema/computer.ts.

## Voice and meetings
Voice assistant: `talk.client.create`, `talk.client.say`, `talk.client.transcript`, `talk.client.steer`, `talk.client.close`, `talk.session.create`, `talk.session.appendAudio`, `talk.session.close`, `talk.speak`, `talk.catalog`, `talk.config`, `talk.mode`, `talk.voice.get`, `talk.voice.set`, `voicewake.get`, `voicewake.set`. Text to speech: `tts.status`, `tts.providers`, `tts.convert`, `tts.speak`, `tts.setProvider`, `tts.setPersona`, `tts.enable`, `tts.disable`. Meetings and transcripts: `transcripts.list`, `transcripts.get`, `transcripts.summarize`, `transcripts.export`, `transcripts.status`. Meeting plugins: extensions/google-meet, zoom-meetings, teams-meetings. Local speech options exist (extensions/tts-local-cli, onnx, llama-cpp, ollama).

## Sandbox
Screen state (Docker availability + configured mode, read-only): `noxil.sandbox.status` (src/noxil/sandbox/status.ts).
Per-agent sandbox settings live in config (`config.get`, `config.patch`, `config.schema.lookup`; agent defaults key `sandbox`, schema src/config/zod-schema.agent-runtime.ts). Approvals: `exec.approvals.get`, `exec.approvals.set`, `exec.approval.list`, `exec.approval.resolve`. Terminal tells you if a shell is confined (`confined` in `terminal.list`). Isolated environments: `environments.list`, `environments.create`, `environments.status`, `environments.destroy`, `environments.session.exec`.

## Channels
`channels.status`, `channels.start`, `channels.stop`, `channels.logout`, `channels.pairing.list`, `channels.pairing.approve`, `channels.pairing.dismiss`. schema/channel-pairing.ts. Channel plugins: whatsapp, telegram, slack, discord, imessage, signal, imap and more under extensions/.

## Logs, settings, status
`logs.tail` (cursor, limit, maxBytes; returns lines, cursor, truncated, reset), `diagnostics.stability`, `health`, `status`, `system.info`, `config.get`, `config.patch`, `config.schema`.

## Coding workspace (file tree, editor, terminal, preview, agent chat)
| Part | Backend | Notes |
|---|---|---|
| Agent chat that edits code | `sessions.create`, `chat.send`, event stream above | the agent works in its workspace directory |
| File tree | `noxil.workspace.tree` (Noxil, depth up to 8, skips node_modules contents), also `sessions.files.list`, `agents.workspace.list` | |
| Open / edit file | `noxil.workspace.read` returns `{content, hash}`; save with `noxil.workspace.write` `{path, content, expectedHash}`; conflict error `details.code = "conflict"` with `currentHash` | |
| New file / folder / rename / delete | `noxil.workspace.write` WITHOUT expectedHash (creates, fails if it exists), `noxil.workspace.mkdir`, `noxil.workspace.rename`, `noxil.workspace.delete` | upstream `sessions.files.set` can only overwrite existing files, which is why these were added |
| Search in files | `noxil.workspace.search` | plain text, case-insensitive |
| Terminal | `terminal.open` (cols, rows, optional agentId/sessionKey), `terminal.input`, `terminal.resize`, `terminal.attach`, `terminal.list`, `terminal.close` | output arrives as events; schema/terminal.ts |
| Live preview | static HTML: `sessions.files.preview` + `sessions.files.assets`; a running dev server: `portal.open` (port) and `portal.list` | re-request preview when files change |

## Persistent memory (Noxil)
Explicit per-user long-term memory: `noxil.memory.remember`, `noxil.memory.recall`, `noxil.memory.get`, `noxil.memory.update`, `noxil.memory.forget`, `noxil.memory.list`, `noxil.memory.stats`, `noxil.memory.export`, `noxil.memory.import` (src/noxil/memory/, handlers in src/gateway/server-methods/noxil.ts). SQLite + FTS5, JSON fallback; scope = authenticated user. The upstream agent auto-memory stays separate: `memory.search`, `memory.get`, `memory.status` (extensions/memory-core).

## Provider registry + smart model router (Noxil)
BYOK providers classified by capability with cheapest-first routing and automatic fallback: `noxil.providers.list`, `noxil.providers.add`, `noxil.providers.update`, `noxil.providers.remove`, `noxil.providers.test`, `noxil.providers.detect`, `noxil.router.route`, `noxil.router.complete`, `noxil.router.generate` (src/noxil/router/). Local providers (Ollama, LM Studio, llama.cpp) are first-class and free (costTier 0). Keys via `noxil.keys.*` ids, resolved at call time, never returned.
RAG over user files with a free local embedding path plus BYOK embeddings: `noxil.rag.addSource`, `noxil.rag.listSources`, `noxil.rag.removeSource`, `noxil.rag.query`, `noxil.rag.stats` (src/noxil/rag/). Paragraph-aware chunking, hashed-token local embeddings (no cost, no network) as default, BYOK provider embeddings when an `embed`-capable provider is configured, per-user scope isolation, embedder-space separation.
Earlier gateway surface (pre-map): entitlements `noxil.license.status`, `noxil.license.refresh`, `noxil.license.portal` (dormant; NOXIL_FEATURE_GATING off = everything unlocked); device key manager `noxil.keys.save` (+ list/remove) backing all provider/connector secrets; sync status `noxil.sync.status` and `noxil.sync.signOut`; connector registry `noxil.connectors.list`.
Response cache for completions: `noxil.router.complete` auto-caches (param `cache:false` to bypass), keyed on capability + candidate set + request payload, per-user scope, TTL + LRU (NOXIL_CACHE_LIMITS); introspection via `noxil.cache.stats`, `noxil.cache.clear` (src/noxil/cache/).
Evals: user-defined prompt-regression suites with substring/regex expectations, run through the live router with per-case results and bounded run history: `noxil.evals.addSuite`, `noxil.evals.listSuites`, `noxil.evals.removeSuite`, `noxil.evals.run`, `noxil.evals.listRuns`, `noxil.evals.getRun` (src/noxil/evals/).
API-key service connectors with live verification and per-scope connection state: `noxil.connectors.catalog`, `noxil.connectors.connect`, `noxil.connectors.disconnect`, `noxil.connectors.status`, `noxil.connectors.test` (src/noxil/connectors/). Telegram is the only chat channel (WhatsApp removed); Higgsfield moved to providers as an image/video generation driver; tokens via `noxil.keys.*`, never returned.
Bounded autonomy: standing tasks on cron with read-only / act-local / act-external levels, one-shot replay-proof approvals for external actions, and an append-only audit log: `noxil.autonomy.addTask`, `noxil.autonomy.listTasks`, `noxil.autonomy.updateTask`, `noxil.autonomy.removeTask`, `noxil.autonomy.runNow`, `noxil.autonomy.tick`, `noxil.autonomy.requestApproval`, `noxil.autonomy.listApprovals`, `noxil.autonomy.approve`, `noxil.autonomy.deny`, `noxil.autonomy.audit` (src/noxil/autonomy/).
Usage + cost metering (transparency on the customer's own provider accounts): per provider+model counters recorded on every non-cached completion, prefix-matched price table with user overrides, free local engines: `noxil.usage.counters`, `noxil.usage.estimate`, `noxil.usage.prices`, `noxil.usage.setPrice`, `noxil.usage.reset` (src/noxil/usage/).
Local-model stack: hardware probe (CPU/RAM/GPU, CUDA+Vulkan), curated HF model store with format+engine tags and hardware fit ranking, live HF search, downloads to NOXIL_MODELS_DIR, bundled llama.cpp server with the full settings surface registered as first-class router provider: `noxil.hardware.probe`, `noxil.hardware.status`, `noxil.engines.status`, `noxil.engines.start`, `noxil.engines.stop`, `noxil.models.catalog`, `noxil.models.search`, `noxil.models.install`, `noxil.models.listInstalls`, `noxil.models.remove` (src/noxil/engines/, src/noxil/models/).
Provider preset catalog (~30 popular hosted providers + locals) with one-call registration and a documented custom OpenAI-compatible escape hatch, plus per-provider model management: `noxil.providers.presets`, `noxil.providers.addPreset`, `noxil.providers.listModels`, `noxil.providers.setEnabledModels` (src/noxil/router/presets.ts).
QR pairing for the future Android app: short-lived single-use setup codes with a QR-ready payload, redeem for long-lived device tokens (stored hashed), device list/revoke: `noxil.pairing.issueCode`, `noxil.pairing.redeem`, `noxil.pairing.listDevices`, `noxil.pairing.revokeDevice` (src/noxil/pairing/).
Telegram channel wiring (only chat channel): verified enable from a saved bot token, launcher env handoff to the upstream bot plugin, status/disable: `noxil.channels.status`, `noxil.channels.enable`, `noxil.channels.disable` (src/noxil/channels/).
Coding workspace file ops (confined to the agent workspace; hash-checked writes): `noxil.workspace.tree`, `noxil.workspace.read`, `noxil.workspace.search`, `noxil.workspace.write`, `noxil.workspace.mkdir`, `noxil.workspace.rename`, `noxil.workspace.delete` (src/noxil/workspace/ops.ts).

## Payment approvals
Spending guard for the browser agent: `noxil.payments.pending`, `noxil.payments.approve`, `noxil.payments.deny` (src/noxil/payments/). Payment-like `computer.invoke` actions are refused until approved.

## ELITE AI
Best-model routing with the user's own keys, toggle and priority list: `noxil.elite.get`, `noxil.elite.set` (src/noxil/elite/).
