---
summary: "Generated inventory of Noxil plugins shipped in core, published externally, or kept source-only"
read_when:
  - You are deciding whether a plugin ships in the core npm package or installs separately
  - You are updating bundled plugin package metadata or release automation
  - You need the current internal vs external plugin list
title: "Plugin inventory"
---

<!-- Generated file. Do not edit by hand.
Run `pnpm plugins:inventory:gen` to rebuild it. -->

This page lists every Noxil plugin with its package, install route, and
description. Operators use it to find a plugin and to see whether that plugin
needs a separate install. Maintainers use it to check bundled plugin metadata
and release automation.

## Definitions

- **Core npm package:** built into the `noxil` npm package and available without a separate plugin install.
- **Official external package:** Noxil-maintained plugin omitted from the core npm package, kept in this official inventory, and installed on demand through NoxHub and/or npm.
- **Source checkout only:** repo-local plugin omitted from published npm artifacts and not advertised as an installable package.

Source checkouts are different from npm installs: after `pnpm install`, bundled
plugins load from `extensions/<id>` so local edits and package-local workspace
dependencies are available.

## Install a plugin

Use the install route in each entry to decide whether install is needed. Plugins
that say `included in Noxil` are already present in the core package.
Official external packages need one install. Installation applies to the running
local Gateway without restarting it; start the Gateway if it was stopped.

For example, Discord is an official external package:

```bash
noxil plugins install @noxil/discord
noxil plugins inspect discord --runtime --json
```

Package specs, including `@noxil/*`, install from NoxHub by default. Only
bare plugin ids without a version or tag retain bundled and official catalog
shortcuts. Use `noxhub:@noxil/discord`
or `npm:@noxil/discord` when you need an explicit source. After install,
follow the plugin's setup doc, such as [Discord](/channels/discord), to add
credentials and channel config. See
[Manage plugins](/plugins/manage-plugins) for update, uninstall, and publishing
commands.

Each entry lists the package, distribution route, and description.

## Core npm package

80 plugins

- **[a2a](/plugins/reference/a2a)** (`@noxil/a2a`) - included in Noxil. A2A v1.0 Agent-to-Agent protocol channel plugin.

- **[active-memory](/plugins/reference/active-memory)** (`noxil`) - included in Noxil. Runs bounded pre-reply memory retrieval and implements per-agent Remember across conversations for eligible private conversations.

- **[admin-http-rpc](/plugins/reference/admin-http-rpc)** (`@noxil/admin-http-rpc`) - included in Noxil. Noxil admin HTTP RPC endpoint.

- **[advisor](/plugins/reference/advisor)** (`@noxil/advisor`) - included in Noxil. Reviews ongoing agent work on the session's own model and offers one short correction.

- **[agent-guidance](/plugins/reference/agent-guidance)** (`@noxil/agent-guidance`) - included in Noxil. Shares instruction files across selected agents without editing their workspace files.

- **[agentsapi](/plugins/reference/agentsapi)** (`@noxil/agentsapi`) - included in Noxil. OpenAI Agents API harness with hosted or self-hosted sessions.

- **[alibaba](/plugins/reference/alibaba)** (`@noxil/alibaba-provider`) - included in Noxil. Adds video generation provider support.

- **[anthropic](/plugins/reference/anthropic)** (`@noxil/anthropic-provider`) - included in Noxil. Anthropic models, Claude CLI, and native Claude session catalog.

- **[apple-fm](/plugins/reference/apple-fm)** (`@noxil/apple-fm-provider`) - included in Noxil. On-device Apple Intelligence inference for lightweight setup and short tasks.

- **[autoreview](/plugins/reference/autoreview)** (`@noxil/autoreview`) - included in Noxil. Review changes in the current sandbox with the installed Auto Review helper.

- **[azure-speech](/plugins/reference/azure-speech)** (`@noxil/azure-speech`) - included in Noxil. Azure AI Speech text-to-speech (MP3, native Ogg/Opus voice notes, PCM telephony).

- **[beam](/plugins/reference/beam)** (`@noxil/beam`) - included in Noxil. Receive coding-session snapshots for viewing and Team handoff.

- **[bifrost](/plugins/reference/bifrost)** (`@noxil/bifrost-provider`) - included in Noxil. Adds Bifrost model provider support to Noxil.

- **[bonjour](/plugins/reference/bonjour)** (`@noxil/bonjour`) - included in Noxil. Advertise the local Noxil gateway over Bonjour/mDNS.

- **[browser](/plugins/reference/browser)** (`@noxil/browser-plugin`) - included in Noxil. Adds agent-callable tools.

- **[canvas](/plugins/reference/canvas)** (`@noxil/canvas-plugin`) - included in Noxil. Presents hosted widget documents on paired macOS panels.

- **[clawrouter](/plugins/reference/clawrouter)** (`@noxil/clawrouter`) - included in Noxil. Adds ClawRouter model provider support to Noxil.

- **[cloudflare](/plugins/reference/cloudflare)** (`@noxil/cloudflare`) - included in Noxil, and also from npm or NoxHub: `@noxil/cloudflare`. Cloudflare R2 storage for named Noxil storage locations.

- **[code-mode-quickjs](/plugins/reference/code-mode-quickjs)** (`@noxil/code-mode-quickjs`) - included in Noxil. Hardened JavaScript execution for Code Mode using QuickJS in WebAssembly.

- **[copilot-proxy](/plugins/reference/copilot-proxy)** (`@noxil/copilot-proxy`) - included in Noxil. Adds Copilot Proxy model provider support to Noxil.

- **[crabbox](/plugins/reference/crabbox)** (`@noxil/crabbox-provider`) - included in Noxil. Cloud worker provider and lease-backed sandbox backend for the Crabbox CLI.

- **[cua-computer](/plugins/reference/cua-computer)** (`@noxil/cua-computer`) - included in Noxil. Experimental CUA Driver computer control for macOS, Windows, and Linux node hosts.

- **[deep-research](/plugins/reference/deep-research)** (`@noxil/deep-research`) - included in Noxil. Bounded research with source-backed findings and explicit gaps.

- **[deepgram](/plugins/reference/deepgram)** (`@noxil/deepgram-provider`) - included in Noxil. Deepgram audio transcription with Nova and Flux models, plus realtime speech recognition.

- **[device-pair](/plugins/reference/device-pair)** (`noxil`) - included in Noxil. Generate setup codes and approve device pairing requests.

- **[document-extract](/plugins/reference/document-extract)** (`@noxil/document-extract-plugin`) - included in Noxil. Extract text and fallback page images from local document attachments.

- **[elevenlabs](/plugins/reference/elevenlabs)** (`@noxil/elevenlabs-speech`) - included in Noxil. Adds media understanding provider support. Adds realtime transcription provider support. Adds text-to-speech provider support.

- **[fal](/plugins/reference/fal)** (`@noxil/fal-provider`) - included in Noxil. Adds fal model provider support to Noxil.

- **[file-transfer](/plugins/reference/file-transfer)** (`@noxil/file-transfer`) - included in Noxil. Fetch, list, and write files on paired nodes via dedicated node commands. Bypasses bash stdout truncation by using base64 over node.invoke for binaries up to 16 MB.

- **[geolocation](/plugins/reference/geolocation)** (`@noxil/geolocation-plugin`) - included in Noxil. Resolves client IP addresses to a coarse city using a locally cached IP-geolocation database.

- **[github](/plugins/reference/github)** (`@noxil/github`) - included in Noxil. Public GitHub link previews and document reader.

- **[github-copilot](/plugins/reference/github-copilot)** (`@noxil/github-copilot-provider`) - included in Noxil. Adds GitHub Copilot model provider support to Noxil.

- **[google](/plugins/reference/google)** (`@noxil/google-plugin`) - included in Noxil. Adds Google, Google Gemini CLI, Google Vertex model provider support to Noxil.

- **[huggingface](/plugins/reference/huggingface)** (`@noxil/huggingface-provider`) - included in Noxil. Inference Providers and optional Hub tools for models, datasets, Spaces, and papers.

- **[imap](/plugins/reference/imap)** (`@noxil/imap`) - included in Noxil. Watch IMAP mailboxes and dispatch authenticated incoming email to isolated agent sessions.

- **[kie](/plugins/reference/kie)** (`@noxil/kie-provider`) - included in Noxil. Adds Kie model provider support to Noxil.

- **[knowledge](/plugins/reference/knowledge)** (`@noxil/knowledge`) - included in Noxil. Evidence-backed knowledge, inspectable in Noxil.

- **[linux-node](/plugins/reference/linux-node)** (`@noxil/linux-node`) - included in Noxil. Desktop notifications, camera capture, and location for Linux node hosts.

- **[litellm](/plugins/reference/litellm)** (`@noxil/litellm-provider`) - included in Noxil. Adds LiteLLM model provider support to Noxil.

- **[llama-cpp](/plugins/reference/llama-cpp)** (`@noxil/llama-cpp-provider`) - included in Noxil, and also from npm or NoxHub: `@noxil/llama-cpp-provider`. Managed and external llama.cpp servers for GGUF chat, embeddings and local images.

- **[llm-task](/plugins/reference/llm-task)** (`@noxil/llm-task`) - included in Noxil. Generic JSON-only LLM tool for structured tasks callable from workflows.

- **[lmstudio](/plugins/reference/lmstudio)** (`@noxil/lmstudio-provider`) - included in Noxil. Adds LM Studio model provider support to Noxil.

- **[logbook](/plugins/reference/logbook)** (`@noxil/logbook`) - included in Noxil. Automatic work journal: captures periodic screen snapshots from a paired node and turns them into a reviewable timeline of your day.

- **[mcp-events](/plugins/reference/mcp-events)** (`@noxil/mcp-events`) - included in Noxil. Subscribe to events from configured MCP accounts and trigger authored automations.

- **[mcp-relay](/plugins/reference/mcp-relay)** (`@noxil/mcp-relay`) - included in Noxil. Connect remote MCP clients to your Noxil Gateway.

- **[memory-core](/plugins/reference/memory-core)** (`@noxil/memory-core`) - included in Noxil. Adds agent-callable tools.

- **[memory-wiki](/plugins/reference/memory-wiki)** (`@noxil/memory-wiki`) - included in Noxil. Persistent wiki compiler and Obsidian-friendly knowledge vault for Noxil.

- **[microsoft](/plugins/reference/microsoft)** (`@noxil/microsoft-speech`) - included in Noxil. Adds text-to-speech provider support.

- **[microsoft-foundry](/plugins/reference/microsoft-foundry)** (`@noxil/microsoft-foundry`) - included in Noxil. Adds Microsoft Foundry model provider support to Noxil.

- **[migrate-claude](/plugins/reference/migrate-claude)** (`@noxil/migrate-claude`) - included in Noxil. Imports Claude Code and Claude Desktop instructions, MCP servers, skills, and safe configuration into Noxil.

- **[migrate-hermes](/plugins/reference/migrate-hermes)** (`@noxil/migrate-hermes`) - included in Noxil. Imports Hermes configuration, memories, skills, and supported credentials into Noxil.

- **[minimax](/plugins/reference/minimax)** (`@noxil/minimax-provider`) - included in Noxil. Adds MiniMax, MiniMax Portal model provider support to Noxil.

- **[nvidia](/plugins/reference/nvidia)** (`@noxil/nvidia-provider`) - included in Noxil. Adds NVIDIA model provider support to Noxil.

- **[oc-path](/plugins/reference/oc-path)** (`@noxil/oc-path`) - included in Noxil. Adds the noxil path CLI for oc:// workspace file addressing.

- **[ollama](/plugins/reference/ollama)** (`@noxil/ollama-provider`) - included in Noxil. Adds Ollama, Ollama Cloud model provider support to Noxil.

- **[omlx](/plugins/reference/omlx)** (`@noxil/omlx-provider`) - included in Noxil. Adds Omlx model provider support to Noxil.

- **[onepassword](/plugins/reference/onepassword)** (`@noxil/onepassword`) - included in Noxil. 1Password SecretRef resolver and curated agent broker with approval policy and SQLite audit history.

- **[openai](/plugins/reference/openai)** (`@noxil/openai-provider`) - included in Noxil. Adds OpenAI model provider support to Noxil.

- **[noxil-id-access](/plugins/reference/noxil-id-access)** (`@noxil/noxil-id-access`) - included in Noxil. Choose who can reach this claw remotely: invite people, approve their requests, and see and remove members.

- **[opencode-go](/plugins/reference/opencode-go)** (`@noxil/opencode-go-provider`) - included in Noxil. Adds OpenCode Go model provider support to Noxil.

- **[openrouter](/plugins/reference/openrouter)** (`@noxil/openrouter-provider`) - included in Noxil. Adds OpenRouter model provider support to Noxil.

- **[policy](/plugins/reference/policy)** (`@noxil/policy`) - included in Noxil. Adds policy-backed doctor checks for workspace conformance.

- **[reef](/plugins/reference/reef)** (`@noxil/reef`) - included in Noxil. Guarded end-to-end encrypted claw channel.

- **[requesty](/plugins/reference/requesty)** (`@noxil/requesty-provider`) - included in Noxil. Adds Requesty model provider support to Noxil.

- **[rerank](/plugins/reference/rerank)** (`@noxil/rerank-provider`) - included in Noxil. Use any /rerank endpoint as a Decision model.

- **[runway](/plugins/reference/runway)** (`@noxil/runway-provider`) - included in Noxil. Adds video generation provider support.

- **[senseaudio](/plugins/reference/senseaudio)** (`@noxil/senseaudio-provider`) - included in Noxil. Adds media understanding provider support.

- **[session-share](/plugins/reference/session-share)** (`@noxil/session-share`) - included in Noxil. Read-only Noxil sessions on paired gateways.

- **[sglang](/plugins/reference/sglang)** (`@noxil/sglang-provider`) - included in Noxil. Adds SGLang model provider support to Noxil.

- **[skill-workshop](/plugins/reference/skill-workshop)** (`@noxil/skill-workshop`) - included in Noxil. Learned skills each agent saves from its own work.

- **[talk-voice](/plugins/reference/talk-voice)** (`noxil`) - included in Noxil. Manage Talk voice selection (list/set).

- **[telegram](/plugins/reference/telegram)** (`@noxil/telegram`) - included in Noxil. Noxil Telegram channel plugin.

- **[together](/plugins/reference/together)** (`@noxil/together-provider`) - included in Noxil. Adds Together model provider support to Noxil.

- **[tts-local-cli](/plugins/reference/tts-local-cli)** (`@noxil/tts-local-cli`) - included in Noxil. Adds text-to-speech provider support.

- **[vault](/plugins/reference/vault)** (`@noxil/vault`) - included in Noxil. HashiCorp Vault SecretRef provider integration.

- **[vllm](/plugins/reference/vllm)** (`@noxil/vllm-provider`) - included in Noxil. Adds vLLM model provider support to Noxil.

- **[web-readability](/plugins/reference/web-readability)** (`@noxil/web-readability-plugin`) - included in Noxil. Extract readable article content from local HTML web fetch responses.

- **[workboard](/plugins/reference/workboard)** (`@noxil/workboard`) - included in Noxil. Dashboard workboard for agent-owned issues and sessions.

- **[x](/plugins/reference/x)** (`@noxil/x`) - included in Noxil. Allowlisted X mentions and public replies.

- **[xai](/plugins/reference/xai)** (`@noxil/xai-plugin`) - included in Noxil. xAI provider for Grok models, Grok web and X search, code execution, speech, and media generation.

## Official external packages

104 plugins

- **[abliteration](/plugins/reference/abliteration)** (`@noxil/abliteration-provider`) - npm or NoxHub: `@noxil/abliteration-provider`. Noxil Abliteration provider plugin.

- **[acpx](/plugins/reference/acpx)** (`@noxil/acpx`) - npm or NoxHub: `@noxil/acpx`. Noxil ACP runtime backend with plugin-owned session and transport management.

- **[amazon-bedrock](/plugins/reference/amazon-bedrock)** (`@noxil/amazon-bedrock-provider`) - npm or NoxHub: `@noxil/amazon-bedrock-provider`. Noxil Amazon Bedrock provider plugin with model discovery, embeddings, and guardrail support.

- **[amazon-bedrock-mantle](/plugins/reference/amazon-bedrock-mantle)** (`@noxil/amazon-bedrock-mantle-provider`) - npm or NoxHub: `@noxil/amazon-bedrock-mantle-provider`. Noxil Amazon Bedrock Mantle provider plugin for OpenAI Responses, Chat Completions, and Anthropic Messages routing.

- **[anthropic-vertex](/plugins/reference/anthropic-vertex)** (`@noxil/anthropic-vertex-provider`) - npm or NoxHub: `@noxil/anthropic-vertex-provider`. Noxil Anthropic Vertex provider plugin for Claude models on Google Vertex AI.

- **[arcee](/plugins/reference/arcee)** (`@noxil/arcee-provider`) - npm or NoxHub: `@noxil/arcee-provider`. Adds Arcee model provider support to Noxil.

- **[baseten](/plugins/reference/baseten)** (`@noxil/baseten-provider`) - npm or NoxHub: `@noxil/baseten-provider`. Noxil Baseten provider plugin.

- **[brave](/plugins/reference/brave)** (`@noxil/brave-plugin`) - npm or NoxHub: `@noxil/brave-plugin`. Noxil Brave Search provider plugin for web search.

- **[buzz](/plugins/reference/buzz)** (`@noxil/buzz`) - npm or NoxHub: `@noxil/buzz`. Connect Noxil agents to Buzz rooms.

- **[byteplus](/plugins/reference/byteplus)** (`@noxil/byteplus-provider`) - npm or NoxHub: `@noxil/byteplus-provider`. Adds BytePlus, BytePlus Plan model provider support to Noxil.

- **[celeris](/plugins/reference/celeris)** (`@noxil/celeris`) - npm or NoxHub: `@noxil/celeris`. Adds Celeris model provider support to Noxil.

- **[cerebras](/plugins/reference/cerebras)** (`@noxil/cerebras-provider`) - npm or NoxHub: `@noxil/cerebras-provider`. Adds Cerebras model provider support to Noxil.

- **[chutes](/plugins/reference/chutes)** (`@noxil/chutes-provider`) - npm or NoxHub: `@noxil/chutes-provider`. Adds Chutes model provider support to Noxil.

- **[clickclack](/plugins/reference/clickclack)** (`@noxil/clickclack`) - npm or NoxHub: `@noxil/clickclack`. Noxil ClickClack channel plugin.

- **[cloudflare-ai-gateway](/plugins/reference/cloudflare-ai-gateway)** (`@noxil/cloudflare-ai-gateway-provider`) - npm or NoxHub: `@noxil/cloudflare-ai-gateway-provider`. Adds Cloudflare AI Gateway model provider support to Noxil.

- **[codex](/plugins/reference/codex)** (`@noxil/codex`) - npm or NoxHub: `@noxil/codex`. Codex app-server harness and native session catalog.

- **[cohere](/plugins/reference/cohere)** (`@noxil/cohere-provider`) - npm or NoxHub: `@noxil/cohere-provider`. Noxil Cohere provider plugin.

- **[comfy](/plugins/reference/comfy)** (`@noxil/comfy-provider`) - npm or NoxHub: `@noxil/comfy-provider`. Adds ComfyUI model provider support to Noxil.

- **[copilot](/plugins/reference/copilot)** (`@noxil/copilot`) - npm or NoxHub: `@noxil/copilot`. Registers the GitHub Copilot agent runtime.

- **[deepinfra](/plugins/reference/deepinfra)** (`@noxil/deepinfra-provider`) - npm or NoxHub: `@noxil/deepinfra-provider`. Adds DeepInfra model provider support to Noxil.

- **[deepseek](/plugins/reference/deepseek)** (`@noxil/deepseek-provider`) - npm or NoxHub: `@noxil/deepseek-provider`. Adds DeepSeek model provider support to Noxil.

- **[diagnostics-otel](/plugins/reference/diagnostics-otel)** (`@noxil/diagnostics-otel`) - npm or NoxHub: `@noxil/diagnostics-otel`. Noxil diagnostics OpenTelemetry exporter for metrics, traces, and logs.

- **[diagnostics-prometheus](/plugins/reference/diagnostics-prometheus)** (`@noxil/diagnostics-prometheus`) - npm or NoxHub: `@noxil/diagnostics-prometheus`. Noxil diagnostics Prometheus exporter for runtime metrics.

- **[diffs](/plugins/reference/diffs)** (`@noxil/diffs`) - npm or NoxHub: `@noxil/diffs`. Noxil read-only diff viewer plugin and file renderer for agents.

- **[diffs-language-pack](/plugins/reference/diffs-language-pack)** (`@noxil/diffs-language-pack`) - npm or NoxHub: `@noxil/diffs-language-pack`. Adds syntax highlighting for languages outside the default diffs viewer set.

- **[discord](/plugins/reference/discord)** (`@noxil/discord`) - npm or NoxHub: `@noxil/discord`. Noxil Discord channel plugin for channels, DMs, commands, and app events.

- **[duckduckgo](/plugins/reference/duckduckgo)** (`@noxil/duckduckgo-plugin`) - npm or NoxHub: `@noxil/duckduckgo-plugin`. Adds web search provider support.

- **[exa](/plugins/reference/exa)** (`@noxil/exa-plugin`) - npm or NoxHub: `@noxil/exa-plugin`. Adds web search provider support.

- **[facetime](/plugins/reference/facetime)** (`@noxil/facetime`) - npm or NoxHub: `@noxil/facetime`. Experimental FaceTime realtime voice carrier for Noxil agents.

- **[fastino](/plugins/reference/fastino)** (`@noxil/fastino-provider`) - npm or NoxHub: `@noxil/fastino-provider`. Native GLiDE Boolean, Choice and Score decisions.

- **[featherless](/plugins/reference/featherless)** (`@noxil/featherless-provider`) - npm or NoxHub: `@noxil/featherless-provider`. Noxil Featherless AI provider plugin.

- **[feishu](/plugins/reference/feishu)** (`@noxil/feishu`) - npm or NoxHub: `@noxil/feishu`. Noxil Feishu/Lark channel plugin for chats and workplace tools (community maintained by @m1heng).

- **[firecrawl](/plugins/reference/firecrawl)** (`@noxil/firecrawl-plugin`) - npm or NoxHub: `@noxil/firecrawl-plugin`. Adds agent-callable tools. Adds web fetch provider support. Adds web search provider support.

- **[fireworks](/plugins/reference/fireworks)** (`@noxil/fireworks-provider`) - npm or NoxHub: `@noxil/fireworks-provider`. Adds Fireworks model provider support to Noxil.

- **[fish-audio-speech](/plugins/reference/fish-audio-speech)** (`@noxil/fish-audio-speech`) - npm or NoxHub: `@noxil/fish-audio-speech`. Fish Audio hosted text-to-speech with streaming, voice notes, and telephony output.

- **[gmi](/plugins/reference/gmi)** (`@noxil/gmi-provider`) - npm or NoxHub: `@noxil/gmi-provider`. Noxil GMI Cloud provider plugin.

- **[google-meet](/plugins/reference/google-meet)** (`@noxil/google-meet`) - npm or NoxHub: `@noxil/google-meet`. Noxil Google Meet participant plugin for joining calls through Chrome or Twilio transports.

- **[googlechat](/plugins/reference/googlechat)** (`@noxil/googlechat`) - npm or NoxHub: `@noxil/googlechat`. Noxil Google Chat channel plugin for spaces and direct messages.

- **[gradium](/plugins/reference/gradium)** (`@noxil/gradium-speech`) - npm or NoxHub: `@noxil/gradium-speech`. Adds text-to-speech provider support.

- **[groq](/plugins/reference/groq)** (`@noxil/groq-provider`) - npm or NoxHub: `@noxil/groq-provider`. Adds Groq model provider support to Noxil.

- **[imessage](/plugins/reference/imessage)** (`@noxil/imessage`) - npm or NoxHub: `@noxil/imessage`. Noxil iMessage channel plugin using imsg on a signed-in Mac.

- **[inworld](/plugins/reference/inworld)** (`@noxil/inworld-speech`) - npm or NoxHub: `@noxil/inworld-speech`. Inworld streaming text-to-speech (MP3, OGG_OPUS, PCM telephony).

- **[irc](/plugins/reference/irc)** (`@noxil/irc`) - npm or NoxHub: `@noxil/irc`. Noxil IRC channel plugin.

- **[kilocode](/plugins/reference/kilocode)** (`@noxil/kilocode-provider`) - npm or NoxHub: `@noxil/kilocode-provider`. Adds Kilocode model provider support to Noxil.

- **[kimi](/plugins/reference/kimi)** (`@noxil/kimi-provider`) - npm or NoxHub: `@noxil/kimi-provider`. Adds Kimi, Kimi Code, Kimi Coding model provider support to Noxil.

- **[levanto](/plugins/reference/levanto)** (`@noxil/levanto`) - npm or NoxHub: `@noxil/levanto`. Native Yes/No, Choice, Scale, Sort, and Tags decisions with explicit abstention.

- **[line](/plugins/reference/line)** (`@noxil/line`) - npm or NoxHub: `@noxil/line`. Noxil LINE channel plugin for LINE Bot API chats.

- **[liquid-ai](/plugins/reference/liquid-ai)** (`@noxil/liquid-ai-provider`) - npm or NoxHub: `@noxil/liquid-ai-provider`. Adds Liquid AI model provider support to Noxil.

- **[lobster](/plugins/reference/lobster)** (`@noxil/lobster`) - npm or NoxHub: `@noxil/lobster`. Lobster workflow tool plugin for typed pipelines and resumable approvals.

- **[longcat](/plugins/reference/longcat)** (`@noxil/longcat-provider`) - npm or NoxHub: `@noxil/longcat-provider`. Noxil LongCat provider plugin.

- **[matrix](/plugins/reference/matrix)** (`@noxil/matrix`) - npm or NoxHub: `@noxil/matrix`. Noxil Matrix channel plugin for rooms and direct messages.

- **[mattermost](/plugins/reference/mattermost)** (`@noxil/mattermost`) - npm or NoxHub: `@noxil/mattermost`. Noxil Mattermost channel plugin.

- **[memory-lancedb](/plugins/reference/memory-lancedb)** (`@noxil/memory-lancedb`) - npm or NoxHub: `@noxil/memory-lancedb`. Noxil LanceDB-backed long-term memory plugin with auto-recall, auto-capture, and vector search.

- **[meta](/plugins/reference/meta)** (`@noxil/meta-provider`) - npm or NoxHub: `@noxil/meta-provider`. Adds Meta model provider support to Noxil.

- **[mistral](/plugins/reference/mistral)** (`@noxil/mistral-provider`) - npm or NoxHub: `@noxil/mistral-provider`. Adds Mistral model provider support to Noxil.

- **[moonshot](/plugins/reference/moonshot)** (`@noxil/moonshot-provider`) - npm or NoxHub: `@noxil/moonshot-provider`. Adds Moonshot model provider support to Noxil.

- **[msteams](/plugins/reference/msteams)** (`@noxil/msteams`) - npm or NoxHub: `@noxil/msteams`. Noxil Microsoft Teams channel plugin for bot conversations.

- **[muse](/plugins/reference/muse)** (`@noxil/muse`) - npm or NoxHub: `@noxil/muse`. Runs Meta models through the Muse Code CLI.

- **[mxc](/plugins/reference/mxc)** (`@noxil/mxc-sandbox`) - npm or NoxHub: `@noxil/mxc-sandbox`. OS-level sandboxed tool execution via MXC: runs commands in a Windows ProcessContainer with configured MXC policy files.

- **[nace](/plugins/reference/nace)** (`@noxil/nace`) - npm or NoxHub: `@noxil/nace`. Adds Nace model provider support to Noxil.

- **[nextcloud-talk](/plugins/reference/nextcloud-talk)** (`@noxil/nextcloud-talk`) - npm or NoxHub: `@noxil/nextcloud-talk`. Noxil Nextcloud Talk channel plugin for conversations.

- **[nostr](/plugins/reference/nostr)** (`@noxil/nostr`) - npm or NoxHub: `@noxil/nostr`. Noxil Nostr channel plugin for NIP-04 encrypted direct messages.

- **[novita](/plugins/reference/novita)** (`@noxil/novita-provider`) - npm or NoxHub: `@noxil/novita-provider`. Adds Novita, Novita AI, Novitaai model provider support to Noxil.

- **[onnx](/plugins/reference/onnx)** (`@noxil/onnx`) - npm or NoxHub: `@noxil/onnx`. Local typed decisions using pinned ONNX classifiers.

- **[opencode](/plugins/reference/opencode)** (`@noxil/opencode-provider`) - npm or NoxHub: `@noxil/opencode-provider`. Adds OpenCode model provider support to Noxil.

- **[openshell](/plugins/reference/openshell)** (`@noxil/openshell-sandbox`) - npm or NoxHub: `@noxil/openshell-sandbox`. Noxil sandbox backend for the NVIDIA OpenShell CLI with mirrored local workspaces and SSH command execution.

- **[parallel](/tools/parallel-search)** (`@noxil/parallel-plugin`) - npm or NoxHub: `@noxil/parallel-plugin`. Adds Parallel model provider support to Noxil.

- **[particle](/plugins/reference/particle)** (`@noxil/particle-provider`) - npm or NoxHub: `@noxil/particle-provider`. Adds Particle model provider support to Noxil.

- **[perplexity](/plugins/reference/perplexity)** (`@noxil/perplexity-plugin`) - npm or NoxHub: `@noxil/perplexity-plugin`. Adds Perplexity Decisions model provider support to Noxil.

- **[pixverse](/plugins/reference/pixverse)** (`@noxil/pixverse-provider`) - npm or NoxHub: `@noxil/pixverse-provider`. Noxil PixVerse video generation provider plugin.

- **[qianfan](/plugins/reference/qianfan)** (`@noxil/qianfan-provider`) - npm or NoxHub: `@noxil/qianfan-provider`. Adds Qianfan model provider support to Noxil.

- **[qqbot](/plugins/reference/qqbot)** (`@tencent-connect/noxil-qqbot`) - npm. Noxil QQ Bot channel plugin for group and direct-message workflows.

- **[qwen](/plugins/reference/qwen)** (`@noxil/qwen-provider`) - npm or NoxHub: `@noxil/qwen-provider`. Adds Qwen, Qwen Cloud, Model Studio, DashScope, Qwen Token Plan, Bailian Token Plan model provider support to Noxil.

- **[radius](/plugins/reference/radius)** (`@noxil/radius-provider`) - npm or NoxHub: `@noxil/radius-provider`. Radius model gateway provider.

- **[raft](/plugins/reference/raft)** (`@noxil/raft`) - npm or NoxHub: `@noxil/raft`. Noxil Raft channel plugin for secure CLI wake bridges.

- **[searxng](/plugins/reference/searxng)** (`@noxil/searxng-plugin`) - npm or NoxHub: `@noxil/searxng-plugin`. Adds web search provider support.

- **[signal](/plugins/reference/signal)** (`@noxil/signal`) - npm or NoxHub: `@noxil/signal`. Noxil Signal channel plugin.

- **[slack](/plugins/reference/slack)** (`@noxil/slack`) - npm or NoxHub: `@noxil/slack`. Noxil Slack channel plugin for channels, DMs, commands, and app events.

- **[slack-huddles](/plugins/reference/slack-huddles)** (`@noxil/slack-huddles`) - npm or NoxHub: `@noxil/slack-huddles`. Join Slack huddles through a dedicated Slack user in Chrome.

- **[sms](/plugins/reference/sms)** (`@noxil/sms`) - npm or NoxHub: `@noxil/sms`. Twilio SMS/MMS channel plugin for Noxil messages.

- **[stepfun](/plugins/reference/stepfun)** (`@noxil/stepfun-provider`) - npm or NoxHub: `@noxil/stepfun-provider`. Adds StepFun, StepFun Plan model provider support to Noxil.

- **[subq](/plugins/reference/subq)** (`@noxil/subq`) - npm or NoxHub: `@noxil/subq`. SubQ Snap typed decisions (not a conversational model).

- **[synology-chat](/plugins/reference/synology-chat)** (`@noxil/synology-chat`) - npm or NoxHub: `@noxil/synology-chat`. Synology Chat channel plugin for Noxil channels and direct messages.

- **[synthetic](/plugins/reference/synthetic)** (`@noxil/synthetic-provider`) - npm or NoxHub: `@noxil/synthetic-provider`. Adds Synthetic model provider support to Noxil.

- **[tavily](/plugins/reference/tavily)** (`@noxil/tavily-plugin`) - npm or NoxHub: `@noxil/tavily-plugin`. Adds agent-callable tools. Adds web search provider support.

- **[team-reports](/plugins/reference/team-reports)** (`@noxil/team-reports`) - npm or NoxHub: `@noxil/team-reports`. Daily, weekly, and monthly team activity reports from GitHub and Discord, with model-written summaries, shown in the Noxil app.

- **[teams-meetings](/plugins/reference/teams-meetings)** (`@noxil/teams-meetings`) - npm or NoxHub: `@noxil/teams-meetings`. Join Microsoft Teams meetings as a Chrome browser guest.

- **[tencent](/plugins/reference/tencent)** (`@noxil/tencent-provider`) - npm or NoxHub: `@noxil/tencent-provider`. Adds Tencent TokenHub, Tencent Tokenplan model provider support to Noxil.

- **[tlon](/plugins/reference/tlon)** (`@noxil/tlon`) - npm or NoxHub: `@noxil/tlon`. Noxil Tlon/Urbit channel plugin for chat workflows.

- **[tokenjuice](/plugins/reference/tokenjuice)** (`@noxil/tokenjuice`) - npm or NoxHub: `@noxil/tokenjuice`. Compacts exec and bash tool results with tokenjuice reducers.

- **[twitch](/plugins/reference/twitch)** (`@noxil/twitch`) - npm or NoxHub: `@noxil/twitch`. Noxil Twitch channel plugin for chat and moderation workflows.

- **[typesafe](/plugins/reference/typesafe)** (`@noxil/typesafe`) - npm or NoxHub: `@noxil/typesafe`. Typed decision provider for hosted Jev and local System One models.

- **[venice](/plugins/reference/venice)** (`@noxil/venice-provider`) - npm or NoxHub: `@noxil/venice-provider`. Adds Venice model provider support to Noxil.

- **[vercel-ai-gateway](/plugins/reference/vercel-ai-gateway)** (`@noxil/vercel-ai-gateway-provider`) - npm or NoxHub: `@noxil/vercel-ai-gateway-provider`. Adds Vercel AI Gateway model provider support to Noxil.

- **[voice-call](/plugins/reference/voice-call)** (`@noxil/voice-call`) - npm or NoxHub: `@noxil/voice-call`. Noxil voice-call plugin for Twilio, Telnyx, and Plivo phone calls.

- **[volcengine](/plugins/reference/volcengine)** (`@noxil/volcengine-provider`) - npm or NoxHub: `@noxil/volcengine-provider`. Adds Volcengine, Volcengine Plan model provider support to Noxil.

- **[voyage](/plugins/reference/voyage)** (`@noxil/voyage-provider`) - npm or NoxHub: `@noxil/voyage-provider`. Adds embedding provider support, including memory search.

- **[vydra](/plugins/reference/vydra)** (`@noxil/vydra-provider`) - npm or NoxHub: `@noxil/vydra-provider`. Adds Vydra model provider support to Noxil.

- **[whatsapp](/plugins/reference/whatsapp)** (`@noxil/whatsapp`) - npm or NoxHub: `@noxil/whatsapp`. Noxil WhatsApp channel plugin for WhatsApp Web chats.

- **[xiaomi](/plugins/reference/xiaomi)** (`@noxil/xiaomi-provider`) - npm or NoxHub: `@noxil/xiaomi-provider`. Adds Xiaomi, Xiaomi Token Plan model provider support to Noxil.

- **[zai](/plugins/reference/zai)** (`@noxil/zai-provider`) - npm or NoxHub: `@noxil/zai-provider`. Adds Z.AI model provider support to Noxil.

- **[zalo](/plugins/reference/zalo)** (`@noxil/zalo`) - npm or NoxHub: `@noxil/zalo`. Noxil Zalo channel plugin for bot and webhook chats.

- **[zalouser](/plugins/reference/zalouser)** (`@noxil/zalouser`) - npm or NoxHub: `@noxil/zalouser`. Noxil Zalo Personal Account plugin via native zca-js integration.

- **[zoom-meetings](/plugins/reference/zoom-meetings)** (`@noxil/zoom-meetings`) - npm or NoxHub: `@noxil/zoom-meetings`. Join Zoom meetings as a Chrome browser guest.

## Source checkout only

3 plugins

- **[qa-channel](/plugins/reference/qa-channel)** (`@noxil/qa-channel`) - source checkout only. Noxil QA synthetic channel plugin.

- **[qa-lab](/plugins/reference/qa-lab)** (`@noxil/qa-lab`) - source checkout only. Noxil QA lab plugin with private debugger UI and scenario runner.

- **[visitor-access](/plugins/reference/visitor-access)** (`@noxil/visitor-access`) - source checkout only. Manage expiring visitor grants through one Cloudflare Access email policy.

## How this page is built

Noxil generates this page from the top-level
`extensions/*/noxil.plugin.json` manifests and the root npm package
`files` exclusions. Optional `package.json` metadata enriches package and
distribution details. Regenerate the page with:

```bash
pnpm plugins:inventory:gen
```
