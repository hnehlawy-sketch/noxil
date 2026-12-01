NOXIL_PLUGINS_FIXTURE_PID_FILES=()
NOXIL_PLUGINS_FIXTURE_EXIT_TRAP_INSTALLED=0
NOXIL_PLUGINS_FIXTURE_PREVIOUS_EXIT_ACTION=""

noxil_plugins_read_positive_int_env() {
  local name="${1:?missing environment variable name}"
  local fallback="${2:?missing fallback value}"
  local value="${!name-}"
  if [[ -z "${!name+x}" ]]; then
    value="$fallback"
  fi
  if [[ ! "$value" =~ ^[0-9]+$ ]] || (( 10#$value < 1 )); then
    echo "invalid $name: $value" >&2
    return 2
  fi
  printf "%s\n" "$((10#$value))"
}

noxil_plugins_read_nonnegative_decimal_env() {
  local name="${1:?missing environment variable name}"
  local fallback="${2:?missing fallback value}"
  local value="${!name-}"
  if [[ -z "${!name+x}" ]]; then
    value="$fallback"
  fi
  if [[ ! "$value" =~ ^[0-9]+([.][0-9]+)?$ ]]; then
    echo "invalid $name: $value" >&2
    return 2
  fi
  printf "%s\n" "$value"
}

noxil_plugins_cleanup_fixture_servers() {
  local pid_file
  local pid
  for pid_file in "${NOXIL_PLUGINS_FIXTURE_PID_FILES[@]:-}"; do
    [[ -f "$pid_file" ]] || continue
    pid="$(cat "$pid_file" 2>/dev/null || true)"
    if [[ "$pid" =~ ^[0-9]+$ ]]; then
      noxil_plugins_stop_fixture_process "$pid"
    fi
    rm -f "$pid_file"
  done
}

# Use explicit statuses: Bash 5.2 bare returns inside EXIT cleanup reuse the original failure.
noxil_plugins_signal_fixture_process() {
  local pid="$1"
  local signal="$2"
  if kill -0 -- "-$pid" >/dev/null 2>&1; then
    kill "-$signal" -- "-$pid" >/dev/null 2>&1 || true
    return 0
  fi
  kill "-$signal" "$pid" >/dev/null 2>&1 || true
}

noxil_plugins_fixture_process_alive() {
  local pid="$1"
  kill -0 "$pid" >/dev/null 2>&1 || kill -0 -- "-$pid" >/dev/null 2>&1
}

noxil_plugins_stop_fixture_process() {
  local pid="$1"
  local _
  local attempts interval
  attempts="$(noxil_plugins_read_positive_int_env NOXIL_PLUGINS_FIXTURE_STOP_ATTEMPTS 40)" || return $?
  interval="$(noxil_plugins_read_nonnegative_decimal_env NOXIL_PLUGINS_FIXTURE_STOP_INTERVAL_SECONDS 0.25)" || return $?
  if declare -F noxil_e2e_stop_process >/dev/null 2>&1; then
    noxil_e2e_stop_process "$pid"
    return "$?"
  fi
  noxil_plugins_signal_fixture_process "$pid" TERM
  for _ in $(seq 1 "$attempts"); do
    ! noxil_plugins_fixture_process_alive "$pid" && { wait "$pid" >/dev/null 2>&1 || true; return 0; }
    sleep "$interval"
  done
  noxil_plugins_signal_fixture_process "$pid" KILL
  wait "$pid" >/dev/null 2>&1 || true
}

noxil_plugins_print_fixture_log() {
  local log_file="$1"
  if declare -F docker_e2e_print_log >/dev/null 2>&1; then
    docker_e2e_print_log "$log_file"
    return
  fi
  if [ ! -f "$log_file" ]; then
    return
  fi

  local max_bytes
  max_bytes="$(noxil_plugins_read_positive_int_env NOXIL_DOCKER_E2E_LOG_PRINT_BYTES 65536)" || return $?

  local log_bytes
  log_bytes="$(wc -c <"$log_file" 2>/dev/null || echo 0)"
  log_bytes="${log_bytes//[[:space:]]/}"
  if ! [[ "$log_bytes" =~ ^[0-9]+$ ]]; then
    log_bytes="0"
  fi
  if [ "$log_bytes" -le "$max_bytes" ]; then
    cat "$log_file"
    return
  fi
  echo "--- ${log_file} truncated: showing last ${max_bytes} of ${log_bytes} bytes ---"
  tail -c "$max_bytes" "$log_file"
}

noxil_plugins_validate_fixture_log_print_bytes() {
  noxil_plugins_read_positive_int_env NOXIL_DOCKER_E2E_LOG_PRINT_BYTES 65536 >/dev/null
}

noxil_plugins_register_fixture_pid_file() {
  local pid_file="$1"
  NOXIL_PLUGINS_FIXTURE_PID_FILES+=("$pid_file")
  noxil_plugins_install_fixture_cleanup_trap
}

noxil_plugins_install_fixture_cleanup_trap() {
  if [[ "${NOXIL_PLUGINS_FIXTURE_EXIT_TRAP_INSTALLED:-0}" = "1" ]]; then
    return
  fi

  local existing_trap
  existing_trap="$(trap -p EXIT || true)"
  if [[ -n "$existing_trap" && "$existing_trap" != *noxil_plugins_fixture_exit_trap* ]]; then
    local existing_action="${existing_trap#trap -- }"
    existing_action="${existing_action% EXIT}"
    eval "NOXIL_PLUGINS_FIXTURE_PREVIOUS_EXIT_ACTION=$existing_action"
  fi

  NOXIL_PLUGINS_FIXTURE_EXIT_TRAP_INSTALLED=1
  trap noxil_plugins_fixture_exit_trap EXIT
}

noxil_plugins_fixture_exit_trap() {
  local status="$?"
  noxil_plugins_cleanup_fixture_servers
  if [[ -n "${NOXIL_PLUGINS_FIXTURE_PREVIOUS_EXIT_ACTION:-}" ]]; then
    eval "$NOXIL_PLUGINS_FIXTURE_PREVIOUS_EXIT_ACTION"
  fi
  exit "$status"
}

pack_fixture_archive() {
  local fixture="$1"
  local pack_dir="$2"
  local output_tgz="$3"
  shift 3

  mkdir -p "$pack_dir/package"
  node scripts/e2e/lib/fixture.mjs "$fixture" "$pack_dir/package" "$@"
  tar -czf "$output_tgz" -C "$pack_dir" package
}

# Frozen corrupt-update scenarios are mounted onto the current harness.
pack_fixture_plugin() {
  pack_fixture_archive plugin "$1" "$2" "$3" "$4" "$5" "$6"
}

pack_fixture_plugin_with_invalid_extension_entry() {
  local pack_dir="$1"
  local output_tgz="$2"
  local id="$3"
  local version="$4"
  local method="$5"
  local name="$6"

  mkdir -p "$pack_dir/package"
  node scripts/e2e/lib/fixture.mjs plugin "$pack_dir/package" "$id" "$version" "$method" "$name"
  node --input-type=module - "$pack_dir/package/package.json" <<'NODE'
import fs from "node:fs";

const packageJsonPath = process.argv[2];
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
packageJson.noxil.extensions = ["./index.js", " "];
fs.writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf8");
NODE
  tar -czf "$output_tgz" -C "$pack_dir" package
}

noxil_plugins_wait_fixture_port() {
  local server_pid="$1" server_port_file="$2" server_log="$3" label="$4"
  for _ in $(seq 1 100); do
    if [[ -s "$server_port_file" ]]; then
      return 0
    fi
    if ! kill -0 "$server_pid" 2>/dev/null; then
      noxil_plugins_print_fixture_log "$server_log"
      return 1
    fi
    sleep 0.1
  done

  noxil_plugins_print_fixture_log "$server_log"
  echo "Timed out waiting for $label." >&2
  return 1
}

start_npm_fixture_registry() {
  local package_name="$1"
  local version="$2"
  local tarball="$3"
  local fixture_dir="$4"
  local server_log="$fixture_dir/npm-registry.log"
  local server_port_file="$fixture_dir/npm-registry-port"
  local server_pid_file="$fixture_dir/npm-registry-pid"

  shift 4

  noxil_plugins_validate_fixture_log_print_bytes || return $?

  node scripts/e2e/lib/plugins/npm-registry-server.mjs "$server_port_file" "$package_name" "$version" "$tarball" "$@" >"$server_log" 2>&1 &
  local server_pid="$!"
  echo "$server_pid" >"$server_pid_file"
  noxil_plugins_register_fixture_pid_file "$server_pid_file"

  noxil_plugins_wait_fixture_port "$server_pid" "$server_port_file" "$server_log" "npm fixture registry"
  local readiness_status=$?
  [ "$readiness_status" -eq 0 ] || return "$readiness_status"
  export NPM_CONFIG_REGISTRY="http://127.0.0.1:$(cat "$server_port_file")"
  # Override both spellings so an inherited prerelease registry cannot win in npm.
  export npm_config_registry="$NPM_CONFIG_REGISTRY"
  return 0
}
