---
summary: "Install Noxil declaratively with Nix"
read_when:
  - You want reproducible, rollback-able installs
  - You're already using Nix/NixOS/Home Manager
  - You want everything pinned and managed declaratively
title: "Nix"
---

Install Noxil declaratively with **[nix-noxil](https://github.com/hnehlawy-sketch/nix-noxil)**, the first-party, batteries-included Home Manager module.

<Info>
The [nix-noxil](https://github.com/hnehlawy-sketch/nix-noxil) repo is the source of truth for Nix installation. This page is a quick overview.
</Info>

## What you get

- Gateway + macOS app + tools (whisper, spotify, cameras), all pinned
- Launchd service that survives reboots
- Plugin system with declarative config
- Instant rollback: `home-manager switch --rollback`

## Quick start

<Steps>
  <Step title="Install Determinate Nix">
    If Nix is not already installed, follow the [Determinate Nix installer](https://github.com/DeterminateSystems/nix-installer) instructions.
  </Step>
  <Step title="Create a local flake">
    Use the agent-first template from the nix-noxil repo:
    ```bash
    mkdir -p ~/code/noxil-local
    git clone https://github.com/hnehlawy-sketch/nix-noxil.git /tmp/nix-noxil
    cp /tmp/nix-noxil/templates/agent-first/flake.nix ~/code/noxil-local/flake.nix
    ```
  </Step>
  <Step title="Configure secrets">
    Set up your messaging bot token and model provider API key. Plain files at `~/.secrets/` work fine.
  </Step>
  <Step title="Fill in template placeholders and switch">
    ```bash
    home-manager switch
    ```
  </Step>
  <Step title="Verify">
    Confirm the launchd service is running and your bot responds to messages.
  </Step>
</Steps>

See the [nix-noxil README](https://github.com/hnehlawy-sketch/nix-noxil) for full module options and examples.

## Nix-mode runtime behavior

When `NOXIL_NIX_MODE=1` is set (automatic with nix-noxil), Noxil uses the Nix-managed install mode. Other Nix packages can set the same mode; nix-noxil is the first-party reference.

For externally managed config without Nix, use
[`NOXIL_CONFIG_READONLY=1`](/cli/config#externally-managed-config). It applies
the same immutable-config enforcement with generic messaging, without enabling
Nix-specific behavior. Existing `NOXIL_NIX_MODE=1` installs need no changes.

You can also set it manually:

```bash
export NOXIL_NIX_MODE=1
```

On macOS, the GUI app does not inherit shell environment variables. Enable Nix mode via `defaults` instead:

```bash
defaults write ai.noxil.mac noxil.nixMode -bool true
```

### What changes in Nix mode

- Auto-install and self-mutation flows are disabled.
- `noxil.json` is treated as immutable. Startup-derived defaults stay runtime-only, and config writers (setup, onboarding, mutating `noxil update`, plugin install/update/uninstall/enable, `doctor --fix`, `doctor --generate-gateway-token`, `noxil config set`) refuse to edit the file.
- Edit the Nix source instead. For nix-noxil, use the agent-first [Quick Start](https://github.com/hnehlawy-sketch/nix-noxil#quick-start) and set config under `programs.noxil.config` or `instances.<name>.config`.
- Missing dependencies surface Nix-specific remediation messages.
- The UI shows a read-only Nix mode banner.

### Telemetry

First-party `nix-noxil` sets `NOXIL_NIX_MODE=1`, which suppresses daily
update checks, feature statistics, installation counts, and update outcomes. If
your Nix package does not enable Nix mode, set `update.checkOnStart = false` in
your declarative Noxil config or `NOXIL_NO_AUTO_UPDATE=1` in the service
environment to stop the same requests.

NoxHub reporting is separate. For `nix-noxil`, set
`programs.noxil.environment.NOXHUB_DISABLE_TELEMETRY = "1";` in Home Manager
and apply it with `home-manager switch`. Set `NOXHUB_DISABLE_TELEMETRY=1` in the
environment of any standalone CLI you use with NoxHub, too. See
[Telemetry controls](/gateway/telemetry#telemetry-controls) for what each switch disables.

### Config and state paths

Noxil reads JSON5 config from `NOXIL_CONFIG_PATH` and stores mutable data in `NOXIL_STATE_DIR`. Under Nix, set these explicitly to Nix-managed locations so runtime state and config stay out of the immutable store.

| Variable               | Default                                 |
| ---------------------- | --------------------------------------- |
| `NOXIL_HOME`        | `HOME` / `USERPROFILE` / `os.homedir()` |
| `NOXIL_STATE_DIR`   | `~/.noxil`                           |
| `NOXIL_CONFIG_PATH` | `$NOXIL_STATE_DIR/noxil.json`     |

### Service PATH discovery

On Linux, the systemd Gateway service auto-discovers Nix-profile binaries so plugins and tools that shell out to `nix`-installed executables work without manual PATH setup:

- When `NIX_PROFILES` is set, every entry is added to the service PATH in right-to-left precedence (matches Nix shell precedence: rightmost wins).
- When `NIX_PROFILES` is unset, `~/.nix-profile/bin` is added as a fallback.

These profile directories follow the trusted system directories in the service PATH.

On macOS, the launchd Gateway service intentionally uses a system-only PATH and does not add Nix profiles or inherit your shell's PATH:

```text
/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
```

If a CLI backend, stdio MCP server, or skill needs a Nix-installed executable, use one of these approaches:

- **CLI-managed service:** install an executable wrapper that adds the required Nix bin directories to `PATH`, then execs Noxil with `"$@"`. Adjust the profile directories below to match your own profiles, and replace `/absolute/path/to/noxil` with your Noxil executable's absolute path:

  ```bash
  mkdir -p ~/.local/bin
  cat > ~/.local/bin/noxil-nix-wrapper <<'EOF'
  #!/bin/sh
  set -eu
  export PATH="$HOME/.nix-profile/bin:/nix/var/nix/profiles/default/bin:$PATH"
  exec /absolute/path/to/noxil "$@"
  EOF
  chmod +x ~/.local/bin/noxil-nix-wrapper
  ```

  Register it with the persistent [`--wrapper` option](/cli/gateway/service#install-with-a-wrapper):

  ```bash
  noxil gateway install --wrapper ~/.local/bin/noxil-nix-wrapper --force
  noxil gateway restart
  ```

  Noxil persists the wrapper for later reinstalls, updates, and Doctor repairs; do not edit the generated LaunchAgent.

- **Per-command configuration:** use the executable's absolute path wherever the integration accepts a command path, rather than relying on a bare command name.
- **nix-noxil-managed service:** add the tools to `programs.noxil.runtimePackages` (or `programs.noxil.instances.<name>.runtimePackages`) in your Home Manager configuration, then run `home-manager switch`. The module adds these packages to the Gateway's runtime PATH without changing your shell's PATH. For example:

  ```nix
  programs.noxil.runtimePackages = [ pkgs.jq ];
  ```

## Related

<CardGroup cols={2}>
  <Card title="nix-noxil" href="https://github.com/hnehlawy-sketch/nix-noxil" icon="arrow-up-right-from-square">
    Source-of-truth Home Manager module and full setup guide.
  </Card>
  <Card title="Setup wizard" href="/start/wizard" icon="wand-magic-sparkles">
    Non-Nix CLI setup walkthrough.
  </Card>
  <Card title="Docker" href="/install/docker" icon="docker">
    Containerized setup as a non-Nix alternative.
  </Card>
  <Card title="Updating" href="/install/updating" icon="arrow-up-right-from-square">
    Updating Home Manager-managed installs alongside the package.
  </Card>
</CardGroup>
