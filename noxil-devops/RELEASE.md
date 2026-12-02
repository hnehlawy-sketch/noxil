# Noxil release checklist (draft)
1. Branch checks green (noxil-ci.yml: lint, tsgo, test, build).
2. Rebrand audit clean: no upstream bundle ids, update URLs or telemetry hosts (apps/linux/src-tauri/tauri.conf.json, appcast*.xml).
3. Generate a NEW updater keypair; public key into tauri.conf.json, private key only in repo secrets (NOXIL_UPDATER_KEY).
4. Tag vX.Y.Z-beta.N first. Release is created as a draft prerelease. Install on a clean machine, then promote to stable.
5. Release notes written from the changelog, then publish.
Secrets (updater key, Android keystore, Apple credentials) never enter the repo or chat. They go in via vault links.

## Mobile / store rules (adapted from the Drive pre-release testing guide)
- Play needs an AAB, not an APK; APK is for direct testing only.
- Back up the Android keystore (vault) and use Play App Signing.
- Run gitleaks on repo (CI) and on the built bundle/APK before any public release.
- Test upgrade-over-old-version (same signing key, higher versionCode) and on old/mid/new devices.
- Staged production rollout: 5%, then 20%, then 100%, watching crash reports between steps.

## Feature gating
All features are unlocked in every build. NOXIL_FEATURE_GATING (default off) is the single switch the code reads, so paid tiers can be added later without rework. Release builds must have it off until the user decides; check this before tagging.

## Signed update manifest
release.yml signs latest.json with noxil-devops/sign-manifest.mjs (Ed25519; secret NOXIL_RELEASE_PRIVATE_KEY_PEM). Clients pin the public key via NOXIL_RELEASE_PUBLIC_KEY_PEM. This key is separate from the license key. Generate it once, store the private half only in repo secrets via a vault link.

