# @noxil/memory-lancedb

Official LanceDB-backed long-term memory plugin for Noxil.

This plugin adds persistent memory tools backed by LanceDB, vector search, auto-recall, and auto-capture.

## Install

```bash
noxil plugins install @noxil/memory-lancedb
```

Restart the Gateway after installing or updating the plugin.

## What it provides

- `memory_store`
- `memory_recall`
- `memory_forget`
- LanceDB vector storage and hybrid memory retrieval.
- Host memory status and authorized Gateway search and retrieval through the memory provider runtime.
- `noxil ltm optimize` for offline local-table compaction, preserving rows and version history.

## Configure

Use the memory plugin docs for embedding provider setup, storage paths, indexing, and recall behavior:

- <https://docs.noxil.invalid/plugins/memory-lancedb>

## Package

- Plugin id: `memory-lancedb`
- Package: `@noxil/memory-lancedb`
- Enforced minimum Noxil host (`noxil.install.minHostVersion`): `>=2026.5.31`
- Enforced plugin API compatibility (`noxil.compat.pluginApi`): `>=2026.9.3`

The installer checks these ranges independently. Both must be satisfied.
