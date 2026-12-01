#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/lib/docker-e2e-image.sh"
source "$ROOT_DIR/scripts/lib/frozen-target-compat.sh"

TARGET_ROOT_DIR="$(cd "${NOXIL_DOCKER_E2E_REPO_ROOT:-$ROOT_DIR}" && pwd)"
KITCHEN_SINK_ASSERTIONS="$(noxil_resolve_frozen_target_file "$TARGET_ROOT_DIR" \
  scripts/e2e/lib/kitchen-sink-plugin/assertions.mjs \
  "$ROOT_DIR/scripts/e2e/lib/kitchen-sink-plugin/assertions.mjs")"
KITCHEN_SINK_NPM_VERSION_FILE="$TARGET_ROOT_DIR/scripts/e2e/lib/kitchen-sink-plugin/npm-version.txt"
IMAGE_NAME="$(docker_e2e_resolve_image "noxil-kitchen-sink-plugin-e2e" NOXIL_KITCHEN_SINK_PLUGIN_E2E_IMAGE)"
NOXIL_DOCKER_E2E_LOG_PRINT_BYTES="$(
  docker_e2e_read_positive_int_env NOXIL_DOCKER_E2E_LOG_PRINT_BYTES 65536
)"
CLAW_HUB_FIXTURE_WAIT_ATTEMPTS="$(
  docker_e2e_read_positive_int_env NOXIL_NOXHUB_FIXTURE_WAIT_ATTEMPTS 600
)"

NOXIL_TEST_STATE_SCRIPT_B64="$(docker_e2e_test_state_shell_b64 kitchen-sink-plugin empty)"
if [[ -n "${NOXIL_KITCHEN_SINK_NPM_SPEC:-}" ]]; then
  KITCHEN_SINK_NPM_SPEC="$NOXIL_KITCHEN_SINK_NPM_SPEC"
else
  if [[ ! -f "$KITCHEN_SINK_NPM_VERSION_FILE" ]]; then
    echo "Frozen target is missing its branch-recorded Kitchen Sink npm version: $KITCHEN_SINK_NPM_VERSION_FILE" >&2
    exit 2
  fi
  KITCHEN_SINK_NPM_VERSION="$(tr -d '[:space:]' <"$KITCHEN_SINK_NPM_VERSION_FILE")"
  if [[ ! "$KITCHEN_SINK_NPM_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([+-][0-9A-Za-z.-]+)?$ ]]; then
    echo "Invalid branch-recorded Kitchen Sink npm version: $KITCHEN_SINK_NPM_VERSION" >&2
    exit 2
  fi
  KITCHEN_SINK_NPM_SPEC="npm:@noxil/kitchen-sink@$KITCHEN_SINK_NPM_VERSION"
fi
KITCHEN_SINK_NPM_MISSING_SPEC="${NOXIL_KITCHEN_SINK_NPM_MISSING_SPEC:-npm:@noxil/kitchen-sink@beta}"

DEFAULT_KITCHEN_SINK_SCENARIOS="$(
  cat <<SCENARIOS
npm-pinned-full|${KITCHEN_SINK_NPM_SPEC}|noxil-kitchen-sink-fixture|npm|success|full
npm-pinned-conformance|${KITCHEN_SINK_NPM_SPEC}|noxil-kitchen-sink-fixture|npm|success|conformance|conformance
npm-pinned-adversarial|${KITCHEN_SINK_NPM_SPEC}|noxil-kitchen-sink-fixture|npm|success|adversarial|adversarial
npm-beta|${KITCHEN_SINK_NPM_MISSING_SPEC}|noxil-kitchen-sink-fixture|npm|failure|none
noxhub-latest|noxhub:@noxil/kitchen-sink@latest|noxil-kitchen-sink-fixture|noxhub|success|basic
noxhub-beta|noxhub:@noxil/kitchen-sink@beta|noxil-kitchen-sink-fixture|noxhub|failure|none
npm-to-noxhub|noxhub:@noxil/kitchen-sink@latest|noxil-kitchen-sink-fixture|noxhub|success|basic||${KITCHEN_SINK_NPM_SPEC}
SCENARIOS
)"
KITCHEN_SINK_SCENARIOS="${NOXIL_KITCHEN_SINK_PLUGIN_SCENARIOS:-$DEFAULT_KITCHEN_SINK_SCENARIOS}"
if [[ "${NOXIL_KITCHEN_SINK_LIVE_NOXHUB:-0}" = "1" ]]; then
  echo "The Noxil Kitchen Sink package is delisted from NoxHub; use the default fixture scenarios or npm scenarios." >&2
  exit 2
fi
MAX_MEMORY_MIB="$(
  if [[ -n "${NOXIL_KITCHEN_SINK_PLUGIN_MAX_MEMORY_MIB:-}" ]]; then
    docker_e2e_read_nonnegative_decimal_env NOXIL_KITCHEN_SINK_PLUGIN_MAX_MEMORY_MIB 2304
  else
    docker_e2e_read_nonnegative_decimal_env NOXIL_KITCHEN_SINK_MAX_MEMORY_MIB 2304
  fi
)"
MAX_CPU_PERCENT="$(docker_e2e_read_nonnegative_decimal_env NOXIL_KITCHEN_SINK_MAX_CPU_PERCENT 1200)"
DOCKER_RUN_TIMEOUT="${NOXIL_KITCHEN_SINK_PLUGIN_DOCKER_RUN_TIMEOUT:-1200s}"
KITCHEN_SINK_CLI_TIMEOUT="${NOXIL_KITCHEN_SINK_PLUGIN_CLI_TIMEOUT:-${KITCHEN_SINK_CLI_TIMEOUT:-180s}}"
CONTAINER_NAME="noxil-kitchen-sink-plugin-e2e-$$"
RUN_LOG="$(mktemp "${TMPDIR:-/tmp}/noxil-kitchen-sink-plugin.XXXXXX")"
STATS_LOG="$(mktemp "${TMPDIR:-/tmp}/noxil-kitchen-sink-plugin-stats.XXXXXX")"

cleanup() {
  docker_e2e_docker_cmd rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
  rm -f "$RUN_LOG" "$STATS_LOG"
}
trap cleanup EXIT

docker_e2e_build_or_reuse "$IMAGE_NAME" kitchen-sink-plugin

DOCKER_ENV_ARGS=(
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  -e "NOXIL_NOXHUB_FIXTURE_WAIT_ATTEMPTS=$CLAW_HUB_FIXTURE_WAIT_ATTEMPTS"
  -e "NOXIL_DOCKER_E2E_LOG_PRINT_BYTES=$NOXIL_DOCKER_E2E_LOG_PRINT_BYTES"
  -e "NOXIL_TEST_STATE_SCRIPT_B64=$NOXIL_TEST_STATE_SCRIPT_B64"
  -e "KITCHEN_SINK_SCENARIOS=$KITCHEN_SINK_SCENARIOS"
  -e "KITCHEN_SINK_CLI_TIMEOUT=$KITCHEN_SINK_CLI_TIMEOUT"
)
capability_status=0
noxil_resolve_frozen_plugin_harness_capabilities \
  "${NOXIL_DOCKER_E2E_REPO_ROOT:-$ROOT_DIR}" || capability_status=$?
[ "$capability_status" -eq 0 ] || exit "$capability_status"
noxil_append_frozen_plugin_harness_docker_env

echo "Running kitchen-sink plugin Docker E2E..."
docker_e2e_docker_cmd rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
docker_e2e_harness_mount_args
DOCKER_COMMAND_TIMEOUT="$DOCKER_RUN_TIMEOUT" docker_e2e_docker_run_cmd run --name "$CONTAINER_NAME" "${DOCKER_E2E_HARNESS_ARGS[@]}" "${DOCKER_ENV_ARGS[@]}" -v "$KITCHEN_SINK_ASSERTIONS:/app/scripts/e2e/lib/kitchen-sink-plugin/assertions.mjs:ro" -i "$IMAGE_NAME" bash scripts/e2e/lib/kitchen-sink-plugin/sweep.sh \
  >"$RUN_LOG" 2>&1 &
docker_pid="$!"

docker_e2e_sample_stats_until_exit \
  "$CONTAINER_NAME" \
  "$docker_pid" \
  "$STATS_LOG" \
  "$RUN_LOG" \
  "Kitchen-sink plugin Docker E2E" \
  "${NOXIL_DOCKER_E2E_STATS_HEARTBEAT_SECONDS:-30}"

set +e
wait "$docker_pid"
run_status="$?"
set -e

docker_e2e_print_log "$RUN_LOG"

if [ "$run_status" -eq 0 ]; then
  node scripts/e2e/lib/docker-stats/assert-resource-ceiling.mjs "$STATS_LOG" "$MAX_MEMORY_MIB" "$MAX_CPU_PERCENT" kitchen-sink
elif [ -s "$STATS_LOG" ]; then
  if ! node scripts/e2e/lib/docker-stats/assert-resource-ceiling.mjs "$STATS_LOG" "$MAX_MEMORY_MIB" "$MAX_CPU_PERCENT" kitchen-sink; then
    echo "RESOURCE_CEILING_FAILED lane=kitchen-sink primary_status=$run_status" >&2
  fi
fi

exit "$run_status"
