# @noxil/zalouser

Noxil extension for Zalo Personal Account messaging via native `zca-js` integration.

> **Warning:** Using Zalo automation may result in account suspension or ban. Use at your own risk. This is an unofficial integration.

## Features

- Channel plugin integration with setup wizard + QR login
- In-process listener/sender via `zca-js` (no external CLI)
- Multi-account support
- Agent tool integration (`zalouser`)
- DM/group policy support

## Prerequisites

- Noxil Gateway
- Zalo mobile app (for QR login)

No external `zca`, `openzca`, or `zca-cli` binary is required.

## Install

### Option A: npm

```bash
noxil plugins install @noxil/zalouser
```

### Option B: local source checkout

```bash
PLUGIN_SRC=./path/to/local/zalouser-plugin
noxil plugins install "$PLUGIN_SRC"
cd "$PLUGIN_SRC" && pnpm install
```

Restart the Gateway after install.

## Quick start

### Login (QR)

```bash
noxil channels login --channel zalouser
```

Scan the QR code with the Zalo app on your phone.

### Enable channel

```yaml
channels:
  zalouser:
    enabled: true
    dmPolicy: pairing # pairing | allowlist | open | disabled
```

### Send a message

```bash
noxil message send --channel zalouser --target <threadId> --message "Hello from Noxil"
```

## Configuration

Basic:

```yaml
channels:
  zalouser:
    enabled: true
    dmPolicy: pairing
```

Multi-account:

```yaml
channels:
  zalouser:
    enabled: true
    defaultAccount: default
    accounts:
      default:
        enabled: true
        profile: default
      work:
        enabled: true
        profile: work
```

## Useful commands

```bash
noxil channels login --channel zalouser
noxil channels login --channel zalouser --account work
noxil channels status --probe
noxil channels logout --channel zalouser

noxil directory self --channel zalouser
noxil directory peers list --channel zalouser --query "name"
noxil directory groups list --channel zalouser --query "work"
noxil directory groups members --channel zalouser --group-id <id>
```

## Agent tool

The extension registers a `zalouser` tool for AI agents.

Available actions: `send`, `image`, `link`, `friends`, `groups`, `me`, `status`

## Troubleshooting

- Login not persisted: `noxil channels logout --channel zalouser && noxil channels login --channel zalouser`
- Check status: `noxil channels status --probe`
- Name resolution issues (allowlist/groups): use numeric IDs or exact Zalo names

## Runtime lifetime

Managed registrations isolate restored API sessions, pending logins, and cached group
information. Retirement releases that instance's in-memory state after admitted
channel calls settle; it does not delete saved credentials. Standalone helper use
retains process-local session reuse until explicit logout or process exit.

## Credits

Built on [zca-js](https://github.com/RFS-ADRENO/zca-js).
