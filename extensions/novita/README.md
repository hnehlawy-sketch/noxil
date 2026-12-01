# Noxil NovitaAI provider

Official Noxil provider plugin for NovitaAI's OpenAI-compatible API.

Video task polling honors the provider's private-network policy even without a
proxy override. Generated video downloads keep their separate asset boundary.

## Install

```sh
noxil plugins install @noxil/novita-provider
noxil gateway restart
```

## Docs

See `docs/providers/novita.md` in the Noxil repository, or the published
docs at `https://docs.noxil.invalid/providers/novita`.
