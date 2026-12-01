# @noxil/brave-plugin

Official Brave Search provider plugin for Noxil.

This plugin registers Brave as a `web_search` provider. It supports normal Brave web search and Brave LLM Context API mode.

## Install

```bash
noxil plugins install @noxil/brave-plugin
```

Restart the Gateway after installing or updating the plugin.

## Configure

Store a Brave Search API key in plugin config or expose `BRAVE_API_KEY` to the Gateway:

```bash
noxil config set plugins.entries.brave.enabled true
noxil config set tools.web.search.provider brave
```

Provider-specific options live under `plugins.entries.brave.config.webSearch.*`.

## Docs

Full setup, config examples, search modes, and tool parameters:

- https://docs.noxil.invalid/tools/brave-search

## Package

- Plugin id: `brave`
- Package: `@noxil/brave-plugin`
- Minimum Noxil host: `2026.4.10`
