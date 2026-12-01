#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/lib/docker-e2e-image.sh"
source "$ROOT_DIR/scripts/lib/frozen-target-compat.sh"
SOURCE_ROOT="${NOXIL_DOCKER_E2E_REPO_ROOT:-$ROOT_DIR}"
IMAGE_NAME="$(docker_e2e_resolve_image "noxil-plugins-e2e" NOXIL_PLUGINS_E2E_IMAGE)"
NOXIL_DOCKER_E2E_LOG_PRINT_BYTES="$(
  docker_e2e_read_positive_int_env NOXIL_DOCKER_E2E_LOG_PRINT_BYTES 65536
)"
CLAW_HUB_PREFLIGHT_BODY_MAX_BYTES="$(
  docker_e2e_read_positive_int_env NOXIL_PLUGINS_E2E_NOXHUB_PREFLIGHT_BODY_MAX_BYTES 1048576
)"
CLAW_HUB_PREFLIGHT_TIMEOUT_MS="$(
  docker_e2e_read_positive_int_env NOXIL_PLUGINS_E2E_NOXHUB_PREFLIGHT_TIMEOUT_MS 30000
)"
PLUGINS_CLI_TIMEOUT="${NOXIL_PLUGINS_CLI_TIMEOUT:-180s}"

noxil_resolve_frozen_plugin_harness_capabilities "$SOURCE_ROOT"

docker_e2e_build_or_reuse "$IMAGE_NAME" plugins

NOXIL_TEST_STATE_SCRIPT_B64="$(docker_e2e_test_state_shell_b64 plugins empty)"
DOCKER_ENV_ARGS=(
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  -e "NOXIL_DOCKER_E2E_LOG_PRINT_BYTES=$NOXIL_DOCKER_E2E_LOG_PRINT_BYTES"
  -e "NOXIL_PLUGINS_E2E_NOXHUB_PREFLIGHT_BODY_MAX_BYTES=$CLAW_HUB_PREFLIGHT_BODY_MAX_BYTES"
  -e "NOXIL_PLUGINS_E2E_NOXHUB_PREFLIGHT_TIMEOUT_MS=$CLAW_HUB_PREFLIGHT_TIMEOUT_MS"
  -e "NOXIL_PLUGINS_CLI_TIMEOUT=$PLUGINS_CLI_TIMEOUT"
  -e "NOXIL_TEST_STATE_SCRIPT_B64=$NOXIL_TEST_STATE_SCRIPT_B64"
)
noxil_append_frozen_plugin_harness_docker_env
for env_name in \
  NOXIL_PLUGIN_LIFECYCLE_TRACE \
  NOXIL_PLUGINS_E2E_NOXHUB \
  NOXIL_PLUGINS_E2E_LIVE_NOXHUB \
  NOXIL_PLUGINS_E2E_NOXHUB_SPEC \
  NOXIL_PLUGINS_E2E_NOXHUB_ID; do
  env_value="${!env_name:-}"
  if [[ -n "$env_value" && "$env_value" != "undefined" && "$env_value" != "null" ]]; then
    DOCKER_ENV_ARGS+=(-e "$env_name")
  fi
done
if [[ "${NOXIL_PLUGINS_E2E_LIVE_NOXHUB:-0}" = "1" ]]; then
  for env_name in \
    NOXIL_NOXHUB_URL \
    NOXHUB_URL \
    NOXHUB_TOKEN \
    NOXHUB_AUTH_TOKEN \
    NOXIL_PLUGINS_E2E_LIVE_NPM_REGISTRY; do
    env_value="${!env_name:-}"
    if [[ -n "$env_value" && "$env_value" != "undefined" && "$env_value" != "null" ]]; then
      DOCKER_ENV_ARGS+=(-e "$env_name")
    fi
  done
fi

echo "Running plugins Docker E2E..."
docker_e2e_run_logged_print_with_harness \
  plugins-run \
  "${DOCKER_ENV_ARGS[@]}" \
  "$IMAGE_NAME" \
  bash scripts/e2e/lib/plugins/sweep.sh

echo "OK"
