---
doc-schema-version: 1
summary: "Uninstall Noxil completely (CLI, service, state, workspace)"
read_when:
  - You want to remove Noxil from a machine
  - The gateway service is still running after uninstall
title: "Uninstall"
---

Remove the service and selected local data first, then [any remaining CLI install](#remove-the-cli). State deletion can also remove installation files nested inside that directory. Choose:

- **Easy path** if `noxil` is still installed.
- **Manual service removal** if the CLI is gone but the service is still running.

## Easy path (CLI still installed)

The command attempts independent requested cleanup scopes and returns a nonzero status if any scope fails or is blocked. Service teardown remains the safety gate for state and workspace deletion; if that gate fails, those data scopes are preserved while app cleanup is still attempted. Partial cleanup is reported explicitly and is never followed by an unconditional completion result.

On Linux hosts without a service manager, service removal is a no-op only when
Noxil can verify that no service or installed definition exists. Selected
state and workspace cleanup can then proceed. A missing or inaccessible user
bus alone is not proof of absence. A running Gateway or other live state owner
still blocks data removal; stop it through its supervisor or terminal first.

Before uninstalling, run `noxil doctor --fix`. It reclaims retained updater
runtimes (`noxil-update-runtime-*` directories in the system temporary
directory or beside the installation); `noxil uninstall` has no scope for
them.

```bash
noxil uninstall
```

The interactive prompt preselects only the Gateway service. For complete local
removal, also select state, workspace, and app in the prompt, or run
`noxil uninstall --all`. State removal preserves configured workspace
directories unless you also select `--workspace`.

State removal also removes literal completion-cache registrations for that
state directory before deleting the cache. Registrations for other profiles,
user-managed portable hooks, unrelated shell settings, and shared PATH entries
remain intact. If a shell profile cannot be updated, or a concurrent edit is
detected before replacement, state deletion stops. Resolve the reported profile
error and retry.

Preview what will be removed (safe):

```bash
noxil uninstall --dry-run --all
```

Non-interactive (automation / npx). Use with caution and only after confirming scopes:

```bash
noxil uninstall --all --yes --non-interactive
npx -y noxil uninstall --all --yes --non-interactive
```

Flags: `--service`, `--state`, `--workspace`, `--app` select individual scopes; `--all` selects all four.

Unlike `noxil uninstall --state`, manual state deletion does not preserve
workspaces. Stop and uninstall the service successfully before deleting files.
Before manual state or prefix deletion, move any configuration you want to keep outside that directory.

1. Stop the gateway service:

```bash
noxil gateway stop
```

2. Uninstall the gateway service (launchd/systemd/schtasks):

```bash
noxil gateway uninstall
```

3. Decide whether to preserve the workspace.

Move every configured workspace you want to keep, including `~/.noxil/workspace`,
outside the state directory before manual deletion. Workspaces inside that directory
will otherwise be deleted with it; they need no separate deletion.

4. Delete state + config:

```bash
rm -rf "${NOXIL_STATE_DIR:-$HOME/.noxil}"
```

If you set `NOXIL_CONFIG_PATH` to a custom location outside the state dir, delete that file too.
Restore preserved workspaces after recreating their parent, or configure their new paths on reinstall.

5. Delete an external workspace only if you want to remove its agent files too:

```bash
rm -rf /path/to/external/workspace
```

6. [Remove the CLI](#remove-the-cli) using the installation owner below.

7. If you installed the macOS app:

```bash
rm -rf /Applications/Noxil.app
```

- If you used profiles (`--profile` / `NOXIL_PROFILE`), repeat steps 3-4 for each state dir (defaults are `~/.noxil-<profile>`).
- In remote mode, the state dir lives on the **gateway host**, so run steps 1-4 there too.

## Manual service removal (CLI not installed)

Use this if the gateway service keeps running but `noxil` is missing.

### macOS (launchd)

Default label is `ai.noxil.gateway` (or `ai.noxil.<profile>` with a profile):

```bash
launchctl bootout gui/$UID/ai.noxil.gateway
rm -f ~/Library/LaunchAgents/ai.noxil.gateway.plist
```

If you used a profile, replace the label and plist name with `ai.noxil.<profile>`.

### Linux (systemd user unit)

Default unit name is `noxil-gateway.service` (or `noxil-gateway-<profile>.service`). A pre-rename `noxil-gateway.service` unit may still exist on machines upgraded from very old installs; `noxil uninstall` / `noxil gateway uninstall` detects and removes it automatically.

```bash
systemctl --user disable --now noxil-gateway.service
rm -f ~/.config/systemd/user/noxil-gateway.service{,.bak}
systemctl --user daemon-reload
```

### Windows (Scheduled Task)

Default task name is `Noxil Gateway` (or `Noxil Gateway (<profile>)`).
The task launches a windowless `gateway.vbs` script under your state dir, which in turn
runs `gateway.cmd`; remove both.

```powershell
schtasks /Delete /F /TN "Noxil Gateway"
Remove-Item -Force "$env:USERPROFILE\.noxil\gateway.cmd" -ErrorAction SilentlyContinue
Remove-Item -Force "$env:USERPROFILE\.noxil\gateway.vbs" -ErrorAction SilentlyContinue
```

If you used a profile, delete the matching task name and the `gateway.cmd` /
`gateway.vbs` files under `~\.noxil-<profile>`.

<a id="normal-install-vs-source-checkout" />
<a id="normal-install-(install.sh-%2F-npm-%2F-pnpm-%2F-bun)" />
<a id="normal-install-install-sh-/-npm-/-pnpm-/-bun" />
<a id="source-checkout-(git-clone)" />
<a id="source-checkout-git-clone" />

## Remove the CLI

Remove the Gateway service **before** deleting a checkout, launcher, or prefix. Inspect the resolved command and its target first; if ownership is unclear, leave it in place. Check [Installer internals](/install/installer) for custom checkout and prefix options.

| Installation method                               | CLI owner and removal                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Global npm (`install.sh` / `install.ps1` default) | Run `npm rm -g noxil` with the npm/prefix that owns this install.                                                                                                                                                                                                                                                                |
| Global pnpm or Bun                                | Run only the matching command: `pnpm remove -g noxil` or `bun remove -g noxil`. For a Bun-only shell launcher, first inspect `$(bun pm bin -g)/noxil` for its `Noxil Bun launcher` header and intended package path, then remove that launcher after removing the package; Bun can leave regular launcher files behind. |
| `install.sh --install-method git`                 | Inspect `~/.local/bin/noxil`; remove that launcher only if it points to the intended checkout, then remove that checkout.                                                                                                                                                                                                        |
| `install.ps1 -InstallMethod git`                  | Inspect `%USERPROFILE%\.local\bin\noxil.cmd`; remove that launcher only if it points to the intended checkout, then remove that checkout.                                                                                                                                                                                        |
| `install-cli.sh` (npm or Git)                     | Inspect `<prefix>/bin/noxil`. The prefix defaults to `~/.noxil`; `--prefix` / `NOXIL_PREFIX` overrides it. Remove a dedicated prefix only after preserving data; Git mode also needs its separate checkout removed.                                                                                                        |
| Direct source checkout                            | Remove only your own wrapper/symlink, then the checkout. Keep shims owned by other installations.                                                                                                                                                                                                                                   |

Git checkouts default to `~/noxil` (`%USERPROFILE%\noxil` on Windows); use the actual target of the launcher, including custom `--git-dir` / `-GitDir` or `NOXIL_GIT_DIR`. On POSIX, `NOXIL_HOME` can change the default checkout. Remove state/workspaces only as selected above.

Before deleting a prefix, move any state, configuration, and workspaces you want to keep outside it. **Never delete a shared prefix wholesale**: remove only verified Noxil files, preserving shared Node runtimes, packages, and tools.

If an `noxil-update-runtime-*` directory remains after the CLI is gone, inspect it before removing it. It mirrors the full installation path, so on Windows its entries can exceed 260 characters, which plain `Remove-Item` in Windows PowerShell 5.1 cannot delete. Use the extended-length prefix with the full drive path (for a network path `\\server\share\...`, use `\\?\UNC\server\share\...` instead):

```powershell
Remove-Item -LiteralPath "\\?\$env:TEMP\noxil-update-runtime-XXXXXX" -Recurse -Force
```

If completion remains after manual state deletion or CLI-only removal, remove only its `# Noxil Completion` block and Noxil source line from the [selected shell profile](/cli/completion#install-flow). `noxil uninstall --state` already removes literal registrations for the state it deletes. Remove a legacy `noxil completion` source/eval line only if it contains no other command; preserve surrounding content.

Remove an installer-added PATH entry only when no other command uses it. Keep shared bin directories such as `~/.local/bin`. On Windows, the same rule applies to portable Node/MinGit and their PATH entries under `%LOCALAPPDATA%\Noxil\deps`.

Open a new shell and check `command -v noxil` (PowerShell: `Get-Command noxil -ErrorAction SilentlyContinue`). If a command still resolves, inspect it: a second install or foreign wrapper may remain.

## Related

- [Install overview](/install)
- [Migration guide](/install/migrating)
- [`noxil uninstall`](/cli/uninstall) — command reference and flags
