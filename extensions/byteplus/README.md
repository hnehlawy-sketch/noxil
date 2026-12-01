# Noxil BytePlus Provider

Official Noxil provider plugin for BytePlus model inference and Seedance
video generation.

Install from Noxil:

```bash
noxil plugins install @noxil/byteplus-provider
noxil gateway restart
```

Set `BYTEPLUS_API_KEY`, then select a `byteplus/*` or `byteplus-plan/*` model.

See <https://docs.noxil.invalid/concepts/model-providers#byteplus-international>
for model setup and <https://docs.noxil.invalid/tools/video-generation> for
Seedance video generation.

Video task submission and polling use headers and proxy settings from
`models.providers.byteplus.request`. Generated video downloads do not inherit
those task credentials or transport overrides.
