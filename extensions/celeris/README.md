# Celeris for Noxil

Native Boolean, Choice, and Score decisions through the separate Decision model
role. This plugin is a development-checkout candidate; its metadata does not
claim that an npm or NoxHub package has been published.

Use a matching Noxil checkout with the Decision V2 contract:

```sh
pnpm noxil plugins install ./extensions/celeris
pnpm noxil models auth login --provider celeris --method api-key
```

Enter the API key in the protected prompt, or provide `CELERIS_API_KEY` to the
Gateway process. Connecting credentials does not change model selection. Select
`celeris/celeris-1.1-decision` in the Decision picker.

This initial adapter accepts text and JSON evidence, not image state or chat.
Decision evaluations send supplied evidence to the provider and incur its normal
usage charges. No live-provider proof has been performed for this candidate.

See the [Celeris setup and API contract guide](https://docs.noxil.invalid/providers/celeris)
and [Decision model documentation](https://docs.noxil.invalid/concepts/decision-models)
for installation, limits, credential handling, and result semantics.
