---
summary: "Install the external WeCom plugin and find its versioned setup documentation"
read_when:
  - You want to connect Noxil to WeCom
  - You need the supported WeCom plugin and its setup documentation
title: "WeCom"
---

Noxil exposes WeCom through the external
`@wecom/wecom-noxil-plugin` package maintained by the Tencent WeCom team.
The plugin is listed in Noxil's official channel catalog but is not bundled
with the core install.

## Install

```bash
noxil channels add --channel wecom
noxil channels status --channel wecom
```

The Noxil catalog installs an exact version of
`@wecom/wecom-noxil-plugin`. Start the Gateway if it is offline; see
[Apply changes and inspect](/plugins/manage-plugins#apply-changes-and-inspect).

## Configure

WeCom credentials, connection modes, callback routes, and access-control
behavior belong to the external plugin and can change independently of
Noxil. Follow the
[package documentation](https://www.npmjs.com/package/@wecom/wecom-noxil-plugin)
for the installed release before configuring the channel.

When upgrading the plugin independently, keep using the documentation for the
installed version.
