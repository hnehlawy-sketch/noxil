# Noxil 🌙

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/hnehlawy-sketch/noxil/main/docs/assets/noxil-banner-light.png">
    <img src="https://raw.githubusercontent.com/hnehlawy-sketch/noxil/main/docs/assets/noxil-banner-dark.png" alt="Noxil">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/hnehlawy-sketch/noxil/actions/workflows/noxil-ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/hnehlawy-sketch/noxil/noxil-ci.yml?branch=main&style=flat-square&label=ci" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License: MIT"></a>
</p>

Noxil is a local-first desktop AI assistant: your chats, memory and settings stay on your own computer, and you bring your own AI provider keys. It is an MIT-licensed fork of [OpenClaw](https://github.com/openclaw/openclaw), rebranded and extended with a local model stack, smart model routing, long-term memory and deep research.

Based on OpenClaw by Peter Steinberger and its contributors. Noxil is early software under active development.

## Network use

Noxil does not run a hosted service for your chats. It does contact outside services in these cases:

- The AI model providers you configure (and local engines on `127.0.0.1`). Your prompts go to the provider you choose.
- Connector setup checks and model downloads, only for the connectors and models you add (for example GitHub, Linear, Hugging Face).
- Update checks. The desktop updater reads a signed manifest from this repository's [releases](https://github.com/hnehlawy-sketch/noxil/releases). The inherited Gateway also has an update check; set `update.checkOnStart: false` to turn it off. Its default telemetry address is a placeholder that does not resolve.
- Optional account sync, if you turn it on: content is encrypted on your device with your passphrase before upload.

This list reflects a code review of `src/noxil/` and the update code, not a full audit. Please report anything that contradicts it.

## Install

There are no packaged installers yet. Build from source (see [Development](#development)). Signed installers and an update channel will be published on the [releases page](https://github.com/hnehlawy-sketch/noxil/releases) when they exist.

## How it fits together

- The [Gateway](docs/gateway/index.md) is the local control plane for sessions, tools, events, and channel connections.
- The [Control UI](docs/web/control-ui.md), CLI, and [TUI](docs/web/tui.md) connect to the Gateway.
- [Channels](docs/channels/index.md) bring the assistant to WhatsApp, Telegram, Slack, Discord, Google Chat, Signal, iMessage, and other messaging services.
- [Companion apps and nodes](docs/platforms/index.md) add voice, Canvas, camera, screen, and device-local actions on supported platforms.

Noxil works with hosted and local [model providers](docs/concepts/model-providers.md). Its [tools](docs/tools/index.md), [skills](docs/tools/skills.md), and plugins extend what an assistant can do.

## Security

Treat inbound messages as untrusted input. DM-capable channels pair unknown senders by default; approve a pairing request with `noxil pairing approve <channel> <code>`.

Tools run on the host for the main session unless you configure sandboxing. Read the [security guide](docs/gateway/security/index.md), [exposure runbook](docs/gateway/security/exposure-runbook.md), and [sandboxing guide](docs/gateway/sandboxing.md) before connecting other users or exposing the Gateway remotely.

## Documentation
> The documentation below is inherited from OpenClaw and is being updated for Noxil. Some links and commands still use upstream names or placeholder addresses.

| Goal                             | Start here                                                                                                                                                                                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Configure models and auth        | [Models](docs/concepts/models.md) · [Model providers](docs/concepts/model-providers.md)                                                                                                                                            |
| Connect a messaging service      | [Channels](docs/channels/index.md)                                                                                                                                                                                                                        |
| Add tools, skills, and plugins   | [Tools](docs/tools/index.md) · [Skills](docs/tools/skills.md) · Plugins · NoxHub                                                                                              |
| Run apps and device nodes        | [Platforms](docs/platforms/index.md) · [Nodes](docs/nodes/index.md)                                                                                                                                                                            |
| Use the CLI and chat commands    | [CLI reference](docs/cli/index.md) · [Slash commands](docs/tools/slash-commands.md)                                                                                                                                                      |
| Configure or operate the Gateway | [Configuration](docs/gateway/configuration.md) · [Architecture](docs/concepts/architecture.md) · [Updating](docs/install/updating.md) · [Release channels](docs/install/development-channels.md) |

## Development

The repository is a pnpm workspace. Plain `npm install` at the repository root is not supported.

```bash
git clone https://github.com/hnehlawy-sketch/noxil.git
cd noxil
pnpm install
pnpm build
pnpm ui:build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow and the [source setup guide](docs/start/setup.md) for the development loop.

## Status and support

Noxil is maintained by Noxil contributors. Use the [issue chooser](https://github.com/hnehlawy-sketch/noxil/issues/new/choose) for bugs and feature requests, and report vulnerabilities privately through [SECURITY.md](SECURITY.md).

## Credits

Noxil is based on [OpenClaw](https://github.com/openclaw/openclaw) by Peter Steinberger and its contributors, released under the MIT license. The commit history keeps their attribution. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for incorporated or adapted code.

## License

[MIT](LICENSE) © Noxil. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for incorporated or adapted code.
