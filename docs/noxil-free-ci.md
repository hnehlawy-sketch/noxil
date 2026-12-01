# Noxil: free build/test infrastructure (researched 2026-12-02)

Goal: run and test Noxil end to end for free, from Syria, with no foreign
bank/card. Vendor pages below were read on 2026-12-02.

## Decision
GitHub private repo + GitHub Actions on the Free plan, plus Codespaces free
quota as the interactive dev box. Both officially serve Syria and need no card.

## Why (sources)
- GitHub announced broad availability for Syria on 2025-09-04 (private and
  paid features, Copilot included); its trade-controls page no longer names
  Syria. https://github.blog/company/github-is-enabling-broader-access-for-developers-in-syria-following-new-government-trade-rules/
  https://docs.github.com/en/site-policy/other-site-policies/github-and-trade-controls
- Free plan included usage: Actions $12/mo compute (private repos, ~1,500
  Linux runner-minutes) + 500 MB storage; Codespaces 120 core-hours + 15 GB.
  https://docs.github.com/en/billing/reference/product-usage-included
  Public repos: standard-runner Actions are free and unlimited (same docs).
- GitHub determines location by IP/payment, not nationality (innoveev guide,
  sources checked 2026-11-16):
  https://www.innoveev.com/guides/developer-tools-from-syria

## Ruled out
- GitLab: still names Syria as not served (trade-compliance page, 2026-02-20).
- Render: terms name Syria (2026-07-10).
- Oracle Cloud Always Free: requires a credit/debit card at signup (no
  virtual/prepaid). https://www.oracle.com/cloud/free/faq/
- Google Cloud Shell: free with a Google Cloud account
  (https://cloud.google.com/shell/pricing) but Google's Cloud Billing setup
  guide (2026-11-10) names Syria among places with restricted access; treat
  as unavailable until tested.
- Azure / OpenAI / Anthropic APIs: Syria not on their supported-country lists.
  (Relevant to BYO AI keys: the Gemini API list added Syria 2026-11-25.)
- AWS/Fly.io/etc.: card required or terms silent on Syria.

## Fallbacks if the $12/mo Actions budget runs short
1. Self-hosted runner on Hani's own PC (free, unlimited minutes for private
   repos; needs the PC online during runs and enough RAM for the build).
2. Make the repo public: standard-runner minutes become unlimited free.
3. Codespaces (120 core-hrs free) for manual end-to-end runs regardless.

## Setup (after Hani approves the push)
1. Create a private repo, push this tree (includes .github/workflows/noxil-ci.yml).
2. Actions tab: noxil-ci runs install -> typecheck -> build on push/PR; the
   full test job runs after it (skippable on manual runs).
3. Nothing in CI needs secrets or a card. NOXIL_FEATURE_GATING stays off.
