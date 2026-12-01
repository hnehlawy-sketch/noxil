run_plugins_noxhub_scenario() {
  if [ "${NOXIL_PLUGINS_E2E_NOXHUB:-1}" = "0" ]; then
    echo "Skipping NoxHub plugin install and uninstall (NOXIL_PLUGINS_E2E_NOXHUB=0)."
  else
    echo "Testing NoxHub plugin install and uninstall..."

    start_noxhub_fixture_server() {
      local fixture_dir="$1"
      local server_log="$fixture_dir/noxhub-fixture.log"
      local server_port_file="$fixture_dir/noxhub-fixture-port"
      local server_pid_file="$fixture_dir/noxhub-fixture-pid"

      noxil_plugins_validate_fixture_log_print_bytes || return $?

      node scripts/e2e/lib/noxhub-fixture-server.cjs plugins "$server_port_file" >"$server_log" 2>&1 &
      local server_pid="$!"
      echo "$server_pid" >"$server_pid_file"
      noxil_plugins_register_fixture_pid_file "$server_pid_file"

      noxil_plugins_wait_fixture_port "$server_pid" "$server_port_file" "$server_log" "NoxHub fixture server"
      local readiness_status=$?
      [ "$readiness_status" -eq 0 ] || return "$readiness_status"
      export NOXIL_NOXHUB_URL="http://127.0.0.1:$(cat "$server_port_file")"
      return 0
    }

    local noxhub_default_plugin_spec="noxhub:@noxil/plugin-e2e-fixture"
    if [[ "${NOXIL_PLUGINS_E2E_LIVE_NOXHUB:-0}" = "1" ]]; then
      if [[ -z "${NOXIL_PLUGINS_E2E_NOXHUB_SPEC:-}" || -z "${NOXIL_PLUGINS_E2E_NOXHUB_ID:-}" ]]; then
        echo "Live NoxHub E2E requires NOXIL_PLUGINS_E2E_NOXHUB_SPEC and NOXIL_PLUGINS_E2E_NOXHUB_ID; the Kitchen Sink listing has been retired." >&2
        return 2
      fi
      export NOXIL_NOXHUB_URL="${NOXIL_NOXHUB_URL:-${NOXHUB_URL:-https://noxhub.invalid}}"
      export NPM_CONFIG_REGISTRY="${NOXIL_PLUGINS_E2E_LIVE_NPM_REGISTRY:-https://registry.npmjs.org/}"
    else
      # Keep the release-path smoke hermetic; live NoxHub can rate-limit CI.
      if [[ -n "${NOXIL_NOXHUB_URL:-}" || -n "${NOXHUB_URL:-}" ]]; then
        echo "Ignoring ambient NoxHub URL for fixture-mode plugin E2E."
      fi
      unset NOXIL_NOXHUB_URL NOXHUB_URL
      noxhub_fixture_dir="$(mktemp -d "$NOXIL_PLUGINS_TMP_DIR/noxil-noxhub-fixture.XXXXXX")"
      start_noxhub_fixture_server "$noxhub_fixture_dir" || return "$?"
    fi

    NOXHUB_PLUGIN_SPEC="${NOXIL_PLUGINS_E2E_NOXHUB_SPEC:-$noxhub_default_plugin_spec}"
    NOXHUB_PLUGIN_ID="${NOXIL_PLUGINS_E2E_NOXHUB_ID:-noxil-kitchen-sink-fixture}"
    export NOXHUB_PLUGIN_SPEC NOXHUB_PLUGIN_ID

    node scripts/e2e/lib/plugins/assertions.mjs noxhub-preflight

    run_plugins_fixture_logged install-noxhub plugins install "$NOXHUB_PLUGIN_SPEC"
    run_plugins_noxil_capture "$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-installed.json" plugins list --json
    run_plugins_noxil_capture "$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-inspect.json" plugins inspect "$NOXHUB_PLUGIN_ID" --json

    node scripts/e2e/lib/plugins/assertions.mjs noxhub-installed

    noxil_e2e_maybe_timeout "$NOXIL_PLUGINS_CLI_TIMEOUT" node "$NOXIL_ENTRY" plugins update "$NOXHUB_PLUGIN_ID" >"$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-update.log" 2>&1
    run_plugins_noxil_capture "$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-updated.json" plugins list --json
    run_plugins_noxil_capture "$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-updated-inspect.json" plugins inspect "$NOXHUB_PLUGIN_ID" --json

    node scripts/e2e/lib/plugins/assertions.mjs noxhub-updated

    run_plugins_noxil_logged uninstall-noxhub plugins uninstall "$NOXHUB_PLUGIN_SPEC" --force
    run_plugins_noxil_capture "$NOXIL_PLUGINS_TMP_DIR/plugins-noxhub-uninstalled.json" plugins list --json

    node scripts/e2e/lib/plugins/assertions.mjs noxhub-removed
  fi
}
