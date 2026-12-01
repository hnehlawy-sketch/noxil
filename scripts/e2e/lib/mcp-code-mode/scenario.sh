#!/usr/bin/env bash
set -euo pipefail

source scripts/lib/noxil-e2e-instance.sh
source scripts/e2e/lib/prepublish-plugin-registry.sh

mode="${1:?missing provider mode}"
port="${2:?missing gateway port}"
mock_port="${3:-}"
log_prefix="/tmp/mcp-code-mode"
case "$mode" in
  live)
    log_prefix="$log_prefix-live"
    unset NOXIL_TESTBOX
    if [ -z "${OPENAI_API_KEY:-}" ]; then
      echo "ERROR: OPENAI_API_KEY was not available inside the container." >&2
      exit 1
    fi
    ;;
  mock)
    : "${mock_port:?missing mock provider port}"
    export NOXIL_DOCKER_OPENAI_BASE_URL="http://127.0.0.1:$mock_port/v1"
    ;;
  *) echo "Unknown MCP code-mode provider mode: $mode" >&2; exit 2 ;;
esac

noxil_e2e_eval_test_state_from_b64 "${NOXIL_TEST_STATE_SCRIPT_B64:?missing NOXIL_TEST_STATE_SCRIPT_B64}"
entry="$(noxil_e2e_resolve_entrypoint)"
gateway_pid=""
mock_pid=""
plugin_registry_pid=""
cleanup() {
  noxil_e2e_stop_process "$gateway_pid"
  noxil_e2e_stop_process "$mock_pid"
  noxil_e2e_stop_process "$plugin_registry_pid"
}
trap cleanup EXIT
dump_debug_logs() {
  echo "MCP code-mode $mode scenario failed with exit code $1" >&2
  noxil_e2e_dump_logs \
    "$log_prefix-gateway.log" \
    "$log_prefix-seed.log" \
    "$log_prefix-plugin-install.log" \
    "$log_prefix-plugin-registry/server.log" \
    /tmp/mcp-code-mode-mock-openai.log \
    "$log_prefix-client.log"
}
noxil_e2e_enable_failure_diagnostics

if [ "$mode" = mock ]; then
  # Keep provider requests private; the client prints only matched result facts.
  export MOCK_REQUEST_LOG="$log_prefix-requests.jsonl"
  (umask 077; : >"$MOCK_REQUEST_LOG")
  mock_pid="$(noxil_e2e_start_mock_openai "$mock_port" /tmp/mcp-code-mode-mock-openai.log)"
  noxil_e2e_wait_mock_openai "$mock_port"
fi
tsx scripts/e2e/mcp-code-mode-gateway-seed.ts >"$log_prefix-seed.log"

# The OpenAI default preset uses Codex. Install its matching candidate with
# fixture consent before starting the packaged Gateway, just as onboarding does.
noxil_prepublish_plugin_registry_start_mounted \
  "$log_prefix-plugin-registry" plugin_registry_pid '["@noxil/codex"]'
codex_install_args=(codex)
if [ -n "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_DIR:-}" ]; then
  codex_install_args=("npm:@noxil/codex@${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_CANDIDATE_VERSION:?missing candidate version}" --pin)
fi
noxil_e2e_fixture_plugin_command noxil_e2e_run_command node "$entry" -- \
  plugins install "${codex_install_args[@]}" >"$log_prefix-plugin-install.log" 2>&1

gateway_pid="$(noxil_e2e_start_gateway "$entry" "$port" "$log_prefix-gateway.log")"
noxil_e2e_wait_gateway_ready "$gateway_pid" "$log_prefix-gateway.log" 480 "$port"
# Keep the client exception last so the outer runner's tail retains it.
(umask 077; : >"$log_prefix-client.log")
tsx scripts/e2e/mcp-code-mode-gateway-client.ts >"$log_prefix-client.log" 2>&1
noxil_e2e_print_log "$log_prefix-client.log"
