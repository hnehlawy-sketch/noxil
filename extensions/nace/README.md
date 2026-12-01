# Nace Drex for Noxil

Native Boolean, Choice, and Score decisions through the separate Decision model
role. This plugin is a development-checkout candidate; its metadata does not
claim that an npm or NoxHub package has been published.

Use a matching Noxil checkout with the Decision V2 contract:

```sh
pnpm noxil plugins install ./extensions/nace
pnpm noxil models auth login --provider nace --method api-key
```

Enter the API key in the protected prompt, or provide `NACE_API_KEY` to the
Gateway process. Connecting credentials does not change model selection. Select
`nace/drex-max-v1.1` in the Decision picker.

This initial adapter accepts text and JSON evidence, not image state or chat.
Decision evaluations send supplied evidence to the provider and incur its normal
usage charges. No live-provider proof has been performed for this candidate.

See the [Nace Drex setup and API contract guide](https://docs.noxil.invalid/providers/nace)
and [Decision model documentation](https://docs.noxil.invalid/concepts/decision-models)
for installation, limits, credential handling, and result semantics.
