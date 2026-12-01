#!/usr/bin/env bash
set -euo pipefail

source scripts/lib/noxil-e2e-instance.sh
source scripts/e2e/lib/prepublish-plugin-registry.sh
noxil_e2e_eval_test_state_from_b64 "${NOXIL_TEST_STATE_SCRIPT_B64:?missing NOXIL_TEST_STATE_SCRIPT_B64}"
export NOXIL_SKIP_CHANNELS=1
export NOXIL_SKIP_GMAIL_WATCHER=1
export NOXIL_SKIP_CRON=1
export NOXIL_SKIP_CANVAS_HOST=1
export NOXIL_SKIP_BROWSER_CONTROL_SERVER=1
export NOXIL_SKIP_ACPX_RUNTIME=1
export NOXIL_SKIP_ACPX_RUNTIME_PROBE=1
export NOXIL_AGENT_HARNESS_FALLBACK=none
export NOXIL_CODEX_MEDIA_PATH_APP_SERVER_LOG="/tmp/noxil-codex-media-path-app-server.jsonl"

PORT="${PORT:?missing PORT}"
TOKEN="${NOXIL_GATEWAY_TOKEN:?missing NOXIL_GATEWAY_TOKEN}"
PLUGIN_SPEC="${NOXIL_CODEX_MEDIA_PATH_PLUGIN_SPEC:-npm:@noxil/codex}"
if [[ -z "${NOXIL_CODEX_MEDIA_PATH_PLUGIN_SPEC:-}" && -n "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR:-}" ]]; then
  PLUGIN_SPEC="npm:@noxil/codex@${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_CANDIDATE_VERSION:?missing candidate version}"
fi
GATEWAY_LOG="/tmp/noxil-codex-media-path-gateway.log"
CLIENT_LOG="/tmp/noxil-codex-media-path-client.log"
PLUGIN_INSTALL_LOG="/tmp/noxil-codex-media-path-plugin-install.log"
PLUGIN_INSPECT_LOG="/tmp/noxil-codex-media-path-plugin-inspect.json"
gateway_pid=""
plugin_registry_pid=""

cleanup() {
  noxil_e2e_stop_process "$gateway_pid"
  noxil_e2e_stop_process "$plugin_registry_pid"
}
trap cleanup EXIT

dump_debug_logs() {
  local status="$1"
  echo "Codex media-path Docker E2E failed with exit code $status" >&2
  noxil_e2e_dump_logs "$PLUGIN_INSTALL_LOG" "$PLUGIN_INSPECT_LOG" "$GATEWAY_LOG" "$CLIENT_LOG" "$NOXIL_CODEX_MEDIA_PATH_APP_SERVER_LOG"
}
noxil_e2e_enable_failure_diagnostics

entry="$(noxil_e2e_resolve_entrypoint)"
mkdir -p "$NOXIL_STATE_DIR" "$NOXIL_TEST_WORKSPACE_DIR"
rm -f "$NOXIL_CODEX_MEDIA_PATH_APP_SERVER_LOG"

noxil_e2e_enable_noxil_cli_timeout
noxil_prepublish_plugin_registry_start_mounted \
  /tmp/noxil-codex-media-path-registry plugin_registry_pid '["@noxil/codex"]'

echo "Installing Codex plugin: $PLUGIN_SPEC"
noxil_e2e_fixture_plugin_command noxil -- plugins install "$PLUGIN_SPEC" --force >"$PLUGIN_INSTALL_LOG" 2>&1
noxil plugins inspect codex --runtime --json >"$PLUGIN_INSPECT_LOG"

node scripts/e2e/lib/codex-media-path/write-config.mjs

gateway_pid="$(noxil_e2e_start_gateway "$entry" "$PORT" "$GATEWAY_LOG")"
noxil_e2e_wait_gateway_ready "$gateway_pid" "$GATEWAY_LOG" 480 "$PORT"

PORT="$PORT" NOXIL_GATEWAY_TOKEN="$TOKEN" \
  tsx scripts/e2e/lib/codex-media-path/client.mjs >"$CLIENT_LOG" 2>&1

noxil_e2e_print_log "$CLIENT_LOG"
echo "Codex media-path Docker E2E passed"
