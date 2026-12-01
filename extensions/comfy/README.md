# @noxil/comfy-provider

Official ComfyUI image, video, and music generation provider plugin for
Noxil.

## Install

```bash
noxil plugins install @noxil/comfy-provider
noxil gateway restart
```

## Configure

Local ComfyUI workflows do not require credentials. Comfy Cloud workflows use
`COMFY_API_KEY` or `COMFY_CLOUD_API_KEY`.

Full workflow, model, and provider configuration:

- https://docs.noxil.invalid/providers/comfy

## Package

- Plugin id: `comfy`
- Package: `@noxil/comfy-provider`
- Minimum Noxil host: `2026.7.2`
