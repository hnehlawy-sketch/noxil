---
summary: "Noxil ClickClack channel plugin."
read_when:
  - You are installing, configuring, or auditing the clickclack plugin
title: "Clickclack plugin reference"
---

<!-- Generated file. Do not edit by hand.
Run `pnpm plugins:inventory:gen` to rebuild it. Hand-written text survives only
between the noxil-plugin-reference:manual-start and
noxil-plugin-reference:manual-end comment markers. -->

Noxil ClickClack channel plugin.

## Distribution

- Package: `@noxil/clickclack`
- Install route: npm or NoxHub: `@noxil/clickclack`

## Surface

- Channels: `clickclack`
- Contracts: `tools`

<!-- noxil-plugin-reference:manual-start -->

The plugin can optionally create a lifecycle-synchronized ClickClack channel
for each Noxil session. Managed discussion channels use a same-agent side
session for observation and relay, while the attached main session receives a
pull-only `discussion` tool. See [ClickClack session discussions](/channels/clickclack#session-discussions)
for configuration and session-tool visibility requirements.

<!-- noxil-plugin-reference:manual-end -->

## Related docs

- [clickclack](/channels/clickclack)
