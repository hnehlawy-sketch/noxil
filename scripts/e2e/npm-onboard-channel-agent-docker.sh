#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
# Installs a prepared Noxil npm tarball in Docker, runs non-interactive
# onboarding for a channel, and verifies one mocked model turn through Gateway.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/lib/docker-e2e-image.sh"
source "$ROOT_DIR/scripts/e2e/lib/prepublish-plugin-registry.sh"
source "$ROOT_DIR/scripts/lib/frozen-target-compat.sh"

TARGET_ROOT_DIR="$(cd "${NOXIL_DOCKER_E2E_REPO_ROOT:-$ROOT_DIR}" && pwd)"
ONBOARD_ASSERTIONS="$(noxil_resolve_frozen_target_file "$TARGET_ROOT_DIR" \
  scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs \
  "$ROOT_DIR/scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs")"
ONBOARD_IDENTITY_ASSERTIONS="$(noxil_resolve_frozen_target_file "$TARGET_ROOT_DIR" \
  scripts/e2e/lib/npm-onboard-channel-agent/execution-identity.mjs \
  "$ROOT_DIR/scripts/e2e/lib/npm-onboard-channel-agent/execution-identity.mjs")"
# The assertion and its config producer are one target-owned contract; mixing
# generations can make a valid frozen package appear to change its default model.
ONBOARD_MOCK_OPENAI_CONFIG="$(noxil_resolve_frozen_target_file "$TARGET_ROOT_DIR" \
  scripts/e2e/lib/fixtures/mock-openai-config.mjs \
  "$ROOT_DIR/scripts/e2e/lib/fixtures/mock-openai-config.mjs")"

IMAGE_NAME="$(docker_e2e_resolve_image "noxil-npm-onboard-channel-agent-e2e" NOXIL_NPM_ONBOARD_E2E_IMAGE)"
DOCKER_TARGET="${NOXIL_NPM_ONBOARD_DOCKER_TARGET:-bare}"
HOST_BUILD="${NOXIL_NPM_ONBOARD_HOST_BUILD:-1}"
PACKAGE_TGZ="${NOXIL_CURRENT_PACKAGE_TGZ:-}"
CHANNEL="${NOXIL_NPM_ONBOARD_CHANNEL:-telegram}"
USE_SOURCE_PLUGIN_PACKAGE="${NOXIL_NPM_ONBOARD_USE_SOURCE_PLUGIN_PACKAGE:-0}"
JSON_ARTIFACT_MAX_BYTES="$(
  docker_e2e_read_positive_int_env NOXIL_NPM_ONBOARD_JSON_ARTIFACT_MAX_BYTES 1048576
)"
STATUS_TEXT_MAX_BYTES="$(
  docker_e2e_read_positive_int_env NOXIL_NPM_ONBOARD_STATUS_TEXT_MAX_BYTES 1048576
)"
run_log=""

trap 'docker_e2e_cleanup_package_run "${PACKAGE_TGZ:-}" "${run_log:-}"' EXIT

case "$CHANNEL" in
telegram | discord | slack) ;;
*)
  echo "NOXIL_NPM_ONBOARD_CHANNEL must be telegram, discord, or slack, got: $CHANNEL" >&2
  exit 1
  ;;
esac

docker_e2e_build_or_reuse "$IMAGE_NAME" npm-onboard-channel-agent "$ROOT_DIR/scripts/e2e/Dockerfile" "$ROOT_DIR" "$DOCKER_TARGET"

if [ -z "$PACKAGE_TGZ" ] && [ "$HOST_BUILD" = "0" ] && [ -z "${NOXIL_CURRENT_PACKAGE_TGZ:-}" ]; then
  echo "NOXIL_NPM_ONBOARD_HOST_BUILD=0 requires NOXIL_CURRENT_PACKAGE_TGZ" >&2
  exit 1
fi
PACKAGE_TGZ="$(docker_e2e_prepare_package_tgz npm-onboard-channel-agent "$PACKAGE_TGZ")"

docker_e2e_package_mount_args "$PACKAGE_TGZ"
run_log="$(docker_e2e_run_log npm-onboard-channel-agent)"
NOXIL_TEST_STATE_SCRIPT_B64="$(docker_e2e_test_state_shell_b64 npm-onboard-channel-agent empty)"

echo "Running npm tarball onboard/channel/agent Docker E2E ($CHANNEL)..."
if docker_e2e_run_with_harness \
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
  -e NOXIL_NPM_ONBOARD_CHANNEL="$CHANNEL" \
  -e NOXIL_NPM_ONBOARD_USE_SOURCE_PLUGIN_PACKAGE="$USE_SOURCE_PLUGIN_PACKAGE" \
  -e "NOXIL_NPM_ONBOARD_JSON_ARTIFACT_MAX_BYTES=$JSON_ARTIFACT_MAX_BYTES" \
  -e "NOXIL_NPM_ONBOARD_STATUS_TEXT_MAX_BYTES=$STATUS_TEXT_MAX_BYTES" \
  -e "NOXIL_TEST_STATE_SCRIPT_B64=$NOXIL_TEST_STATE_SCRIPT_B64" \
  -v "$ONBOARD_ASSERTIONS:/app/scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs:ro" \
  -v "$ONBOARD_IDENTITY_ASSERTIONS:/app/scripts/e2e/lib/npm-onboard-channel-agent/execution-identity.mjs:ro" \
  -v "$ONBOARD_MOCK_OPENAI_CONFIG:/app/scripts/e2e/lib/fixtures/mock-openai-config.mjs:ro" \
  "${DOCKER_E2E_PACKAGE_ARGS[@]}" \
  -i "$IMAGE_NAME" bash -s >"$run_log" 2>&1 <<'EOF'; then
set -Eeuo pipefail

source scripts/lib/noxil-e2e-instance.sh
source scripts/e2e/lib/prepublish-plugin-registry.sh
noxil_e2e_eval_test_state_from_b64 "${NOXIL_TEST_STATE_SCRIPT_B64:?missing NOXIL_TEST_STATE_SCRIPT_B64}"
export NOXIL_TEST_STATE_HOME
identity_assertions=scripts/e2e/lib/npm-onboard-channel-agent/execution-identity.mjs
node "$identity_assertions" clean-home
export NPM_CONFIG_PREFIX="$HOME/.npm-global"
export PATH="$NPM_CONFIG_PREFIX/bin:$PATH"
export OPENAI_API_KEY="sk-noxil-npm-onboard-e2e"
export NOXIL_GATEWAY_TOKEN="npm-onboard-channel-agent-token"

CHANNEL="${NOXIL_NPM_ONBOARD_CHANNEL:?missing NOXIL_NPM_ONBOARD_CHANNEL}"
PORT="18789"
MOCK_PORT="0"
SUCCESS_MARKER="NOXIL_AGENT_E2E_OK_ASSISTANT"
scenario_tmp="$(mktemp -d "${TMPDIR:-/tmp}/noxil-npm-onboard-channel-agent.XXXXXX")"
MOCK_REQUEST_LOG="$scenario_tmp/mock-openai-requests.jsonl"
export SUCCESS_MARKER MOCK_REQUEST_LOG
mock_pid=""
plugin_registry_pid=""
gateway_pid=""

case "$CHANNEL" in
  telegram)
    CHANNEL_TOKEN="123456:noxil-npm-onboard-token"
    DEP_SENTINEL="grammy"
    CHANNEL_ADD_ARGS=(--token "$CHANNEL_TOKEN")
    CHANNEL_CONFIG_TOKENS=("$CHANNEL_TOKEN")
    ;;
  discord)
    CHANNEL_TOKEN="noxil-npm-onboard-discord-token"
    DEP_SENTINEL="discord-api-types"
    CHANNEL_ADD_ARGS=(--token "$CHANNEL_TOKEN")
    CHANNEL_CONFIG_TOKENS=("$CHANNEL_TOKEN")
    ;;
  slack)
    SLACK_BOT_TOKEN="xoxb-noxil-npm-onboard-slack-token"
    SLACK_APP_TOKEN="xapp-noxil-npm-onboard-slack-token"
    DEP_SENTINEL="@slack/bolt"
    CHANNEL_ADD_ARGS=(--bot-token "$SLACK_BOT_TOKEN" --app-token "$SLACK_APP_TOKEN")
    CHANNEL_CONFIG_TOKENS=("$SLACK_BOT_TOKEN" "$SLACK_APP_TOKEN")
    ;;
  *)
    echo "unsupported channel: $CHANNEL" >&2
    exit 1
    ;;
esac

cleanup() {
  noxil_e2e_stop_process "${gateway_pid:-}"
  noxil_e2e_stop_process "${mock_pid:-}"
  noxil_e2e_stop_process "${plugin_registry_pid:-}"
  rm -rf "$scenario_tmp"
}
trap cleanup EXIT

dump_debug_logs() {
  local status="$1"
  echo "npm onboard/channel/agent scenario failed with exit code $status" >&2
  noxil_e2e_dump_logs \
    /tmp/noxil-install.log \
    /tmp/noxil-codex-plugin-install.log \
    /tmp/noxil-channel-plugin-install.log \
    /tmp/noxil-onboard.json \
    /tmp/noxil-channels-status.json \
    /tmp/noxil-channels-status.err \
    /tmp/noxil-status.txt \
    /tmp/noxil-status.err \
    /tmp/noxil-doctor.log \
    /tmp/noxil-agent.combined \
    /tmp/noxil-agent.err \
    /tmp/noxil-agent.json \
    /tmp/noxil-mock-openai.log \
    "$scenario_tmp/gateway-before.log" \
    "$scenario_tmp/gateway-after.log" \
    "$MOCK_REQUEST_LOG" \
    "$NOXIL_HOME/.noxil/noxil.json" \
    "$NOXIL_HOME/.noxil/agents/main/agent/auth-profiles.json"
}
noxil_e2e_enable_failure_diagnostics

required_plugins='["@noxil/codex"]'
if [ "${NOXIL_NPM_ONBOARD_USE_SOURCE_PLUGIN_PACKAGE:-0}" = "1" ] && [ "$CHANNEL" != "telegram" ]; then
  if [ -z "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR:-}" ]; then
    echo "source channel fixture requires NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR with the matching candidate companion" >&2
    exit 1
  fi
  required_plugins="[\"@noxil/codex\",\"@noxil/$CHANNEL\"]"
fi
if [ -n "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR:-}" ]; then
  noxil_prepublish_plugin_registry_start_mounted \
    /tmp/noxil-npm-onboard-plugin-registry plugin_registry_pid "$required_plugins"
fi

noxil_e2e_install_package /tmp/noxil-install.log

command -v noxil >/dev/null
noxil_e2e_enable_noxil_cli_timeout
package_root="$(noxil_e2e_package_root)"
if [ -d "$package_root/dist/extensions/$CHANNEL" ]; then
  CHANNEL_PACKAGE_MODE="bundled"
else
  CHANNEL_PACKAGE_MODE="external"
  echo "$CHANNEL is not packaged with core Noxil; its plugin must be installed before channel configuration."
fi

# Older packages own their automatic setup; consent support, not a version,
# establishes whether this fixture must explicitly preinstall required plugins.
plugin_install_help="$(noxil plugins install --help)"
fixture_consent="$(printf '%s' "$plugin_install_help" | node scripts/e2e/lib/package-compat.mjs fixture-consent)"
if [ -n "$fixture_consent" ]; then
  codex_install_args=(codex)
  if [ -n "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR:-}" ]; then
    candidate_version="${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_CANDIDATE_VERSION:?missing candidate version}"
    codex_install_args=("npm:@noxil/codex@$candidate_version" --pin)
  fi
  # Published packages use the official catalog's source selection;
  # mounted candidates use only the exact companion verified above.
  noxil_e2e_fixture_plugin_command noxil -- plugins install "${codex_install_args[@]}" \
    >/tmp/noxil-codex-plugin-install.log 2>&1
fi

mock_pid="$(noxil_e2e_start_mock_openai "$MOCK_PORT" /tmp/noxil-mock-openai.log)"
MOCK_PORT="$(noxil_e2e_wait_mock_openai "$MOCK_PORT" 80 400 "" "$mock_pid" /tmp/noxil-mock-openai.log)"

echo "Running non-interactive onboarding..."
noxil onboard --non-interactive --accept-risk \
  --mode local \
  --auth-choice openai-api-key \
  --secret-input-mode ref \
  --gateway-port "$PORT" \
  --gateway-bind loopback \
  --skip-daemon \
  --skip-ui \
  --skip-skills \
  --skip-health \
  --json >/tmp/noxil-onboard.json

node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs assert-onboard-state "$HOME"

noxil_e2e_assert_dep_absent "$DEP_SENTINEL" "$HOME/.noxil"

if [ "$CHANNEL_PACKAGE_MODE" = "external" ] && [ -n "$fixture_consent" ]; then
  channel_install_args=("$CHANNEL")
  if [ "${NOXIL_NPM_ONBOARD_USE_SOURCE_PLUGIN_PACKAGE:-0}" = "1" ] && [ "$CHANNEL" != "telegram" ]; then
    # The verified registry preserves candidate bytes through the official npm
    # installer; a local archive would not establish official plugin provenance.
    channel_install_args=("npm:@noxil/$CHANNEL@$candidate_version" --pin)
  fi
  noxil_e2e_fixture_plugin_command noxil -- plugins install "${channel_install_args[@]}" \
    >/tmp/noxil-channel-plugin-install.log 2>&1
fi

echo "Configuring $CHANNEL..."
noxil_e2e_run_logged channel-add "$NOXIL_E2E_CLI_BIN" channels add --channel "$CHANNEL" "${CHANNEL_ADD_ARGS[@]}"
node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs assert-channel-config "$CHANNEL" "${CHANNEL_CONFIG_TOKENS[@]}"

echo "Checking status surfaces for $CHANNEL..."
noxil channels status --json >/tmp/noxil-channels-status.json 2>/tmp/noxil-channels-status.err
noxil status >/tmp/noxil-status.txt 2>/tmp/noxil-status.err
node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs assert-status-surfaces "$CHANNEL" /tmp/noxil-channels-status.json /tmp/noxil-status.txt

echo "Running doctor after channel activation..."
noxil doctor --repair --non-interactive >/tmp/noxil-doctor.log 2>&1
if [ "$CHANNEL_PACKAGE_MODE" = "external" ]; then
  noxil_e2e_assert_dep_present "$DEP_SENTINEL" "$HOME/.noxil"
else
  noxil_e2e_assert_dep_absent "$DEP_SENTINEL" "$HOME/.noxil"
fi

node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs configure-mock-model "$MOCK_PORT"
node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs assert-mock-model-config "$MOCK_PORT"
node "$identity_assertions" empty
noxil config set logging.audit.enabled true
noxil config set logging.audit.executionIdentity true

echo "Running local agent turn against mocked OpenAI..."
if noxil agent --local \
  --agent main \
  --session-id npm-onboard-channel-agent \
  --message "Return the success marker from the test server." \
  --thinking off \
  --json >/tmp/noxil-agent.combined 2>&1; then
  agent_status=0
else
  agent_status=$?
fi
if [ "$agent_status" -ne 0 ]; then
  dump_debug_logs "$agent_status"
  exit "$agent_status"
fi

node scripts/e2e/lib/npm-onboard-channel-agent/assertions.mjs assert-agent-turn "$SUCCESS_MARKER" "$MOCK_REQUEST_LOG"
run_id="$(node "$identity_assertions" run-id)"

# The local CLI flushes its audit writer before exiting. Inspect once after that
# boundary; polling a read-only inspector would hide lost admission writes.
entry="$(noxil_e2e_package_entrypoint "$package_root")"
export NOXIL_SKIP_CHANNELS=1 NOXIL_SKIP_GMAIL_WATCHER=1 NOXIL_SKIP_CANVAS_HOST=1
gateway_pid="$(noxil_e2e_start_gateway "$entry" "$PORT" "$scenario_tmp/gateway-before.log")"
noxil_e2e_wait_gateway_ready "$gateway_pid" "$scenario_tmp/gateway-before.log" 300 "$PORT"
noxil audit --run "$run_id" --explain --json >"$scenario_tmp/identity-before.json"
execution_id="$(node "$identity_assertions" verify "$scenario_tmp/identity-before.json")"
noxil_e2e_stop_process "$gateway_pid"
gateway_pid=""
gateway_pid="$(noxil_e2e_start_gateway "$entry" "$PORT" "$scenario_tmp/gateway-after.log")"
noxil_e2e_wait_gateway_ready "$gateway_pid" "$scenario_tmp/gateway-after.log" 300 "$PORT"
noxil audit --execution "$execution_id" --explain --json >"$scenario_tmp/identity-after.json"
node "$identity_assertions" verify "$scenario_tmp/identity-after.json" "$scenario_tmp/identity-before.json" >/dev/null
echo "Installed CLI execution identity survived Gateway restart with private fixture data omitted."

echo "npm tarball onboard/channel/agent Docker E2E passed for $CHANNEL"
EOF
  echo "npm tarball onboard/channel/agent Docker E2E passed ($CHANNEL)"
else
  status=$?
  docker_e2e_print_log "$run_log"
  exit "$status"
fi
