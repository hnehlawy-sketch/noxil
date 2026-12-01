#!/usr/bin/env bash

resolve_upgrade_survivor_paths() {
  ARTIFACT_ROOT="$(dirname "${NOXIL_UPGRADE_SURVIVOR_SUMMARY_JSON:-/tmp/noxil-upgrade-survivor-artifacts/summary.json}")"
  RUNTIME_ROOT="${NOXIL_UPGRADE_SURVIVOR_RUNTIME_ROOT:-/tmp/noxil-upgrade-survivor-runtime}"
  SUMMARY_JSON="${NOXIL_UPGRADE_SURVIVOR_SUMMARY_JSON:-$ARTIFACT_ROOT/summary.json}"
  case "${NOXIL_UPGRADE_SURVIVOR_SCENARIO:-base}" in
    base|legacy-operator-state|missing-load-path|package-publication-recovery|package-verification-recovery|package-stranded-first-hop|auth-profile-v2026-7-2-beta-5)
      npm_config_prefix="$RUNTIME_ROOT/npm-prefix" ;;
    projects-doctor|projects-startup-migration)
      npm_config_prefix="/tmp/noxil-upgrade-survivor-package" ;;
    *) npm_config_prefix="$ARTIFACT_ROOT/npm-prefix" ;;
  esac
  BASELINE_PACKAGE_ROOT="$npm_config_prefix/lib/node_modules/noxil"
  BASELINE_BIN_DIR="$npm_config_prefix/bin"
  BASELINE_INSTALL_LOG="$ARTIFACT_ROOT/baseline-install.log"
  UPDATE_JSON="$ARTIFACT_ROOT/update.json"
  UPDATE_ERR="$ARTIFACT_ROOT/update.err"
  export NOXIL_UPGRADE_SURVIVOR_ARTIFACT_ROOT="$ARTIFACT_ROOT"
  export NOXIL_UPGRADE_SURVIVOR_RUNTIME_ROOT="$RUNTIME_ROOT"
  export npm_config_prefix NPM_CONFIG_PREFIX="$npm_config_prefix"
}
