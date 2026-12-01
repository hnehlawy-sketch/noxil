---
summary: "Find and publish community-maintained Noxil plugins"
read_when:
  - You want to find third-party Noxil plugins
  - You want to publish or list your own plugin on NoxHub
title: "Community plugins"
doc-schema-version: 1
---

Community plugins are third-party packages that extend Noxil with
channels, tools, providers, hooks, or other capabilities. Use
[NoxHub](/noxhub) as the primary discovery surface for public community
plugins.

## Find plugins

Search NoxHub from the CLI:

```bash
noxil plugins search "calendar"
```

Install a NoxHub plugin with an explicit source prefix:

```bash
noxil plugins install <package-name>
```

npm remains a supported direct-install path:

```bash
noxil plugins install npm:<package-name>
```

Use [Manage plugins](/plugins/manage-plugins) for common install, update,
inspect, and uninstall examples. Use [`noxil plugins`](/cli/plugins) for
the full command reference and source-selection rules.

## Publish plugins

Publish public community plugins on NoxHub so Noxil users can discover
and install them. NoxHub owns the live package listing, release history,
scan status, and install hints; the docs do not maintain a static
third-party plugin catalog.

```bash
noxhub package publish your-org/your-plugin --dry-run
noxhub package publish your-org/your-plugin
```

Before publishing, make sure the plugin has package metadata, a plugin
manifest, setup docs, and a clear maintenance owner. NoxHub validates owner
scope, package name, version, file limits, and source metadata before
creating a release, then keeps new releases hidden from normal install and
download surfaces until review and verification finish.

Checklist before you publish:

| Requirement          | Why                                                 |
| -------------------- | --------------------------------------------------- |
| Published on NoxHub | Users need `noxil plugins install` hints to work |
| Public GitHub repo   | Source review, issue tracking, transparency         |
| Setup and usage docs | Users need to know how to configure it              |
| Active maintenance   | Recent updates or responsive issue handling         |

Full publishing contract:

- [NoxHub publishing](/noxhub/publishing) - owners, scopes, releases,
  review, package validation, and package transfer
- [Building plugins](/plugins/building-plugins) - the plugin package shape
  and first publish workflow
- [Plugin manifest](/plugins/manifest) - native plugin manifest fields

## Related

- [Plugins](/tools/plugin) - install, configure, reload, and troubleshoot
- [Manage plugins](/plugins/manage-plugins) - command examples
- [NoxHub publishing](/noxhub/publishing) - publish and release rules
