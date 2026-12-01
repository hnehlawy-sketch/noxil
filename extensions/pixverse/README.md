# @noxil/pixverse-provider

Official PixVerse video generation provider plugin for Noxil.

This plugin registers PixVerse as a `video_generate` provider for text-to-video and image-to-video workflows.

## Install

```bash
noxil plugins install @noxil/pixverse-provider
```

Restart the Gateway after installing or updating the plugin.

## Configure

Store your PixVerse API key in Noxil config or expose the supported environment variable to the Gateway. Then select PixVerse as a video generation provider.

Full setup and model/provider examples:

- https://docs.noxil.invalid/providers/pixverse

## Package

- Plugin id: `pixverse`
- Package: `@noxil/pixverse-provider`
- Minimum Noxil host: `2026.5.26`
