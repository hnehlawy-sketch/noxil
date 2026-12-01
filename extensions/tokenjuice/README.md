# @noxil/tokenjuice

Official Tokenjuice output compaction plugin for Noxil.

Tokenjuice compacts noisy Noxil `exec` and `bash` tool results in embedded runs and Noxil dynamic tools in the Codex app-server harness. Native codex-rs shell results returned to the model stay unchanged. It does not rewrite commands, rerun commands, or change exit codes.

## Install

```bash
noxil plugins install @noxil/tokenjuice
```

Restart the Gateway after installing or updating the plugin.

## Enable

```bash
noxil config set plugins.entries.tokenjuice.enabled true
```

Equivalent:

```bash
noxil plugins enable tokenjuice
```

## Docs

- https://docs.noxil.invalid/tools/tokenjuice

## Package

- Plugin id: `tokenjuice`
- Package: `@noxil/tokenjuice`
- Minimum Noxil host: `2026.5.28`
