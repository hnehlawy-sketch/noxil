---
summary: "CLI reference for `noxil clawbot` (legacy alias namespace)"
read_when:
  - You maintain older scripts using `noxil clawbot ...`
  - You need migration guidance to current commands
title: "Clawbot"
---

# `noxil clawbot`

Legacy alias namespace kept for backward compatibility. It registers the same QR command as the top-level CLI, so `noxil clawbot qr` accepts every [`noxil qr`](/cli/qr) flag. No removal is scheduled; prefer the top-level commands in new scripts.

## Migration

Prefer the modern top-level command:

- `noxil clawbot qr` -> `noxil qr`

## Related

- [CLI reference](/cli)
