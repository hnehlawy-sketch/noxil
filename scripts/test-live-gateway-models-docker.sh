#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
set -euo pipefail

SCRIPT_ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ROOT_DIR="${NOXIL_LIVE_DOCKER_REPO_ROOT:-$SCRIPT_ROOT_DIR}"
ROOT_DIR="$(cd "$ROOT_DIR" && pwd)"
TRUSTED_HARNESS_DIR="${NOXIL_LIVE_DOCKER_TRUSTED_HARNESS_DIR:-$SCRIPT_ROOT_DIR}"
if [[ -z "$TRUSTED_HARNESS_DIR" || ! -d "$TRUSTED_HARNESS_DIR" ]]; then
  echo "ERROR: trusted live Docker harness directory not found: ${TRUSTED_HARNESS_DIR:-<empty>}." >&2
  exit 1
fi
TRUSTED_HARNESS_DIR="$(cd "$TRUSTED_HARNESS_DIR" && pwd)"
source "$TRUSTED_HARNESS_DIR/scripts/lib/live-docker-auth.sh"
IMAGE_NAME="${NOXIL_IMAGE:-noxil:local}"
LIVE_IMAGE_NAME="${NOXIL_LIVE_IMAGE:-${IMAGE_NAME}-live}"
CONFIG_DIR="${NOXIL_CONFIG_DIR:-$HOME/.noxil}"
WORKSPACE_DIR="${NOXIL_WORKSPACE_DIR:-$HOME/.noxil/workspace}"
PROFILE_FILE="$(noxil_live_default_profile_file)"
LIVE_GATEWAY_MAX_MODELS="$(noxil_live_read_positive_int_env NOXIL_LIVE_GATEWAY_MAX_MODELS 8)"
LIVE_GATEWAY_STEP_TIMEOUT_MS="$(noxil_live_read_positive_int_env NOXIL_LIVE_GATEWAY_STEP_TIMEOUT_MS 45000)"
LIVE_GATEWAY_MODEL_TIMEOUT_MS="$(noxil_live_read_positive_int_env NOXIL_LIVE_GATEWAY_MODEL_TIMEOUT_MS 90000)"
DOCKER_AUTH_PRESTAGED=0
DOCKER_TRUSTED_HARNESS_CONTAINER_DIR="/trusted-harness"
DOCKER_TRUSTED_HARNESS_MOUNT=(-v "$TRUSTED_HARNESS_DIR":"$DOCKER_TRUSTED_HARNESS_CONTAINER_DIR":ro)
noxil_live_init_temp_dirs
noxil_live_init_cli_tools_dir
noxil_live_init_cache_home_dir
noxil_live_init_managed_home
noxil_live_init_profile_mount

noxil_live_collect_auth_for_providers "${NOXIL_LIVE_GATEWAY_PROVIDERS:-}"
noxil_live_finalize_auth_mounts
CONTAINER_NODE_OPTIONS="$(noxil_live_container_node_options)"

read -r -d '' LIVE_TEST_CMD <<'EOF' || true
set -euo pipefail
[ -f "$HOME/.profile" ] && [ -r "$HOME/.profile" ] && source "$HOME/.profile" || true
trusted_scripts_dir="${NOXIL_LIVE_DOCKER_SCRIPTS_DIR:-/src/scripts}"
source "$trusted_scripts_dir/lib/live-docker-stage.sh"
export NPM_CONFIG_PREFIX="$HOME/.npm-global"
export npm_config_prefix="$NPM_CONFIG_PREFIX"
export PATH="$NPM_CONFIG_PREFIX/bin:$PATH"
mkdir -p "$NPM_CONFIG_PREFIX" "$XDG_CACHE_HOME" "$COREPACK_HOME" "$NPM_CONFIG_CACHE"
chmod 700 "$XDG_CACHE_HOME" "$COREPACK_HOME" "$NPM_CONFIG_CACHE" || true
tmp_dir="$(mktemp -d)"
noxil_live_stage_mounted_auth
noxil_live_stage_workspace "$tmp_dir"
cd "$tmp_dir"
noxil_live_prepare_cli_backend_docker_packages \
  "${NOXIL_LIVE_GATEWAY_PROVIDERS:-}" \
  "${NOXIL_LIVE_GATEWAY_MODELS:-}"
noxil_live_stage_gemini_auth
noxil_live_run_staged_script scripts/test-live -- src/gateway/gateway-models.profiles.live.test.ts
EOF

NOXIL_LIVE_DOCKER_REPO_ROOT="$ROOT_DIR" "$TRUSTED_HARNESS_DIR/scripts/test-live-build-docker.sh"
if noxil_live_uses_managed_bind_dirs; then
  noxil_live_chown_bind_dirs_for_container_user \
    "$LIVE_IMAGE_NAME" \
    "$DOCKER_USER" \
    "$CLI_TOOLS_DIR" \
    "$CACHE_HOME_DIR" \
    "${DOCKER_HOME_DIR:-}"
fi

echo "==> Run gateway live model tests (profile keys)"
echo "==> Target: src/gateway/gateway-models.profiles.live.test.ts"
echo "==> Profile file: $PROFILE_STATUS"
echo "==> External auth dirs: ${AUTH_DIRS_CSV:-none}"
echo "==> External auth files: ${AUTH_FILES_CSV:-none}"
DOCKER_RUN_ARGS=()
noxil_live_init_docker_run_args DOCKER_RUN_ARGS "${NOXIL_LIVE_GATEWAY_DOCKER_RUN_TIMEOUT:-2100s}"
DOCKER_RUN_ARGS+=(--rm -t \
  -u "$DOCKER_USER" \
  --entrypoint bash \
  -e OPENAI_API_KEY \
  -e OPENAI_BASE_URL \
  -e ANTHROPIC_API_KEY \
  -e GEMINI_API_KEY \
  -e GOOGLE_API_KEY \
  -e MINIMAX_API_KEY \
  -e OPENROUTER_API_KEY \
  -e FIREWORKS_API_KEY \
  -e DEEPSEEK_API_KEY \
  -e XAI_API_KEY \
  -e ZAI_API_KEY \
  -e Z_AI_API_KEY \
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
  -e HOME=/home/node \
  -e NODE_OPTIONS="$CONTAINER_NODE_OPTIONS" \
  -e NOXIL_SKIP_CHANNELS=1 \
  -e NOXIL_SUPPRESS_NOTES=1 \
  -e NOXIL_DOCKER_AUTH_PRESTAGED="$DOCKER_AUTH_PRESTAGED" \
  -e NOXIL_DOCKER_AUTH_DIRS_RESOLVED="$AUTH_DIRS_CSV" \
  -e NOXIL_DOCKER_AUTH_FILES_RESOLVED="$AUTH_FILES_CSV" \
  -e NOXIL_LIVE_DOCKER_SCRIPTS_DIR="${DOCKER_TRUSTED_HARNESS_CONTAINER_DIR}/scripts" \
  -e NOXIL_LIVE_DOCKER_SOURCE_STAGE_MODE="${NOXIL_LIVE_DOCKER_SOURCE_STAGE_MODE:-copy}" \
  -e NOXIL_LIVE_TEST=1 \
  -e NOXIL_LIVE_TEST_QUIET="${NOXIL_LIVE_TEST_QUIET:-}" \
  -e NOXIL_LIVE_WRAPPER_HEARTBEAT_MS="${NOXIL_LIVE_WRAPPER_HEARTBEAT_MS:-}" \
  -e NOXIL_LIVE_REQUIRE_PROFILE_KEYS="${NOXIL_LIVE_REQUIRE_PROFILE_KEYS:-}" \
  -e NOXIL_LIVE_GATEWAY_MODELS="${NOXIL_LIVE_GATEWAY_MODELS:-modern}" \
  -e NOXIL_LIVE_GATEWAY_PROVIDERS="${NOXIL_LIVE_GATEWAY_PROVIDERS:-}" \
  -e NOXIL_LIVE_GATEWAY_THINKING="${NOXIL_LIVE_GATEWAY_THINKING:-}" \
  -e NOXIL_LIVE_GATEWAY_SMOKE="${NOXIL_LIVE_GATEWAY_SMOKE:-1}" \
  -e NOXIL_LIVE_GATEWAY_MAX_MODELS="$LIVE_GATEWAY_MAX_MODELS" \
  -e NOXIL_LIVE_GATEWAY_HEARTBEAT_MS="${NOXIL_LIVE_GATEWAY_HEARTBEAT_MS:-}" \
  -e NOXIL_LIVE_GATEWAY_STEP_TIMEOUT_MS="$LIVE_GATEWAY_STEP_TIMEOUT_MS" \
  -e NOXIL_LIVE_GATEWAY_MODEL_TIMEOUT_MS="$LIVE_GATEWAY_MODEL_TIMEOUT_MS" \
  -e NOXIL_VITEST_FS_MODULE_CACHE=0)
noxil_live_append_array DOCKER_RUN_ARGS DOCKER_HOME_MOUNT
noxil_live_append_array DOCKER_RUN_ARGS DOCKER_TRUSTED_HARNESS_MOUNT
DOCKER_RUN_ARGS+=(\
  -v "$CLI_TOOLS_DIR":/home/node/.npm-global \
  -v "$CACHE_HOME_DIR":/home/node/.cache \
  -v "$ROOT_DIR":/src:ro \
  -v "$CONFIG_DIR":/home/node/.noxil \
  -v "$WORKSPACE_DIR":/home/node/.noxil/workspace)
noxil_live_append_array DOCKER_RUN_ARGS EXTERNAL_AUTH_MOUNTS
noxil_live_append_array DOCKER_RUN_ARGS PROFILE_MOUNT
DOCKER_RUN_ARGS+=(\
  "$LIVE_IMAGE_NAME" \
  -lc "$LIVE_TEST_CMD")
"${DOCKER_RUN_ARGS[@]}"
