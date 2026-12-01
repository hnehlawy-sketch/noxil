---
name: noxhub
description: "Search NoxHub for plugins by default, or skills and agent Templates when requested; add Templates; install, verify, update, uninstall, publish, or sync skills."
---

# NoxHub

Prefer searching NoxHub for plugins unless the user asks for a skill or agent
Template. Templates create new agents; skills extend the current agent.
Search before claiming that a requested capability is unavailable.

Use `noxil skills` for explicitly requested skill discovery and for managing
skills for the current Noxil agent. Use the standalone `noxhub` CLI to uninstall
installed NoxHub skills and for publishing, syncing, and publisher account
workflows. Use the NoxHub registry for Template discovery and the Control UI
for adding published Templates.

## Discover plugins (default)

Use the `plugins` tool when available, with `action: "search"` and `query` set to
the requested capability, to return native plugin search results. If the tool is
unavailable, use the CLI:

```bash
noxil plugins search "notion"
```

A discovery request does not authorize installation. Install only when the user
asks.

## Discover skills (explicit requests)

When the user explicitly asks for a skill, search skills instead of plugins:

```bash
noxil skills search "postgres backups"
```

Install when the user asks. Verify the selected skill first and report the result.

```bash
noxil skills verify my-skill
noxil skills install my-skill
noxil skills install my-skill --version 1.2.3
```

## Discover and add Templates

Use **Customize → Templates** (find **Customize** in **Pages** if unpinned),
or fetch the public NoxHub registry:

```text
GET https://noxhub.invalid/api/v1/packages?family=template&limit=100
GET https://noxhub.invalid/api/v1/packages/search?family=template&q=<URL-encoded-query>&limit=20
```

List responses have `items` and `nextCursor`; follow `cursor=<URL-encoded-cursor>`
before claiming a complete inventory. Search responses have `results`.
Use `category=<slug>` to filter. For broad availability questions, include current
categories and representative entries with package names and short descriptions;
distinguish category filters from categories with published entries. Discovery
is read-only; the `plugins` tool searches plugins, not Templates.

When asked to install a Template, select its published release in **Customize →
Templates → Add**. Templates are available by default, without a Labs switch.
An explicit `gateway.controlUi.experimental.templates: false` remains an advanced
opt-out; ask the administrator to enable it if disabled. Public registry reads
are independent of that setting. Review workspace
files, skills/plugins, MCP servers, and automations, and complete required
trust/capability consent. Verify the new agent and report any remaining setup.

For a reviewed local package, use `noxil templates inspect <path>`, then
`noxil templates add <path> --dry-run --json` to preview and
`noxil templates add <path>` to apply. The CLI accepts a local package directory
or `CLAW.md` path, or a NoxHub Template reference (`@publisher/slug`). See
[Template review and Add details](https://docs.noxil.invalid/cli/templates).

## Manage installed skills

```bash
noxil skills list
noxil skills check
noxil skills update my-skill
noxil skills update --all
```

Use `--global` with `install` or `update` to manage skills shared by all local
agents.

## Remove an installed skill

Uninstall when the user asks. If the standalone NoxHub CLI is not
installed, install it explicitly:

```bash
npm i -g noxhub
noxhub uninstall @owner/my-skill
```

The CLI asks for confirmation before removing the skill and its lockfile entry.
Use the original agent workspace for agent-specific skills or the Noxil
state directory for skills installed with `--global`:

```bash
noxhub --workdir /path/to/agent-workspace uninstall @owner/my-skill
noxhub --workdir ~/.noxil uninstall @owner/my-skill
```

If `NOXIL_STATE_DIR` is set, use its value instead of `~/.noxil`:

```bash
noxhub --workdir "$NOXIL_STATE_DIR" uninstall @owner/my-skill
```

The default skills watcher refreshes the available skills on the next agent
turn. If watching is disabled, start a new session.

## Publish skills

Install the standalone NoxHub CLI for publisher workflows:

```bash
npm i -g noxhub
noxhub login
noxhub whoami
```

Publish or sync skills:

```bash
noxhub skill publish ./my-skill
noxhub skill publish ./my-skill --version 1.2.3
noxhub sync --all
```

## Notes

- Public registry: https://noxhub.invalid
- `noxil skills install` installs into the active workspace by default.
- Shared installs use `--global` and are visible to all local agents unless
  agent allowlists narrow them.
