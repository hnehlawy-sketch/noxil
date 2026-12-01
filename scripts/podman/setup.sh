#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
# One-time host setup for rootless Noxil in Podman. Uses the current
# non-root user throughout, builds or pulls the image into that user's Podman
# store, writes config under ~/.noxil by default, and uses the repo-local
# launch script at ./scripts/run-noxil-podman.sh.
#
# Usage: ./scripts/podman/setup.sh [--quadlet|--container]
#   --quadlet   Install a Podman Quadlet as the current user's systemd service
#   --container Only install image + config; you start the container manually (default)
#   Or set NOXIL_PODMAN_QUADLET=1 (or 0) to choose without a flag.
#
# After this, start the gateway manually:
#   ./scripts/run-noxil-podman.sh launch
#   ./scripts/run-noxil-podman.sh launch setup
# Or, if you used --quadlet:
#   systemctl --user start noxil.service
set -euo pipefail

REPO_PATH="${NOXIL_REPO_PATH:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
source "$REPO_PATH/scripts/lib/build-metadata.sh"
source "$REPO_PATH/scripts/lib/host-timeout.sh"
# shellcheck source=scripts/podman/common.sh
source "$REPO_PATH/scripts/podman/common.sh"
RUN_SCRIPT_SRC="$REPO_PATH/scripts/run-noxil-podman.sh"
QUADLET_TEMPLATE="$REPO_PATH/scripts/podman/noxil.container.in"
NOXIL_USER="$(id -un)"
NOXIL_HOME="${HOME:-}"
NOXIL_CONFIG_DIR="${NOXIL_CONFIG_DIR:-}"
NOXIL_WORKSPACE_DIR="${NOXIL_WORKSPACE_DIR:-}"
NOXIL_IMAGE="${NOXIL_PODMAN_IMAGE:-${NOXIL_IMAGE:-noxil:local}}"
NOXIL_CONTAINER_NAME="${NOXIL_PODMAN_CONTAINER:-noxil}"
PLATFORM_NAME="$(uname -s 2>/dev/null || echo unknown)"
HOST_GATEWAY_PORT="${NOXIL_PODMAN_GATEWAY_HOST_PORT:-${NOXIL_GATEWAY_PORT:-18789}}"
QUADLET_GATEWAY_PORT="18789"
PODMAN_PULL_TIMEOUT="${NOXIL_PODMAN_SETUP_PULL_TIMEOUT:-600s}"
PODMAN_BUILD_TIMEOUT="${NOXIL_PODMAN_SETUP_BUILD_TIMEOUT:-1800s}"

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing dependency: $1" >&2
    exit 1
  fi
}

run_podman_pull() {
  local image="$1"
  noxil_host_timeout_cmd "$PODMAN_PULL_TIMEOUT" podman pull "$image"
}

run_podman_build() {
  noxil_host_timeout_cmd "$PODMAN_BUILD_TIMEOUT" podman build "$@"
}

validate_container_name() {
  local value="$1"
  validate_single_line_value "container name" "$value"
  [[ "$value" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] ||
    fail "Invalid container name: $value"
}

validate_image_name() {
  local value="$1"
  validate_single_line_value "image name" "$value"
  case "$value" in
    oci-archive:*|docker-archive:*|dir:*|oci:*|containers-storage:*|docker-daemon:*|archive:* )
      fail "Invalid image name: transport prefixes are not allowed: $value"
      ;;
  esac
  [[ "$value" =~ ^[A-Za-z0-9][A-Za-z0-9._/:@-]*$ ]] ||
    fail "Invalid image name: $value"
}

escape_sed_replacement_pipe_delim() {
  printf '%s' "$1" | sed -e 's/[\\&|]/\\&/g'
}

seed_local_control_ui_origins() {
  local file="$1"
  local port="$2"
  local dir=""
  local tmp=""
  ensure_safe_write_file_path "config file" "$file"
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Warning: python3 not found; unable to seed gateway.controlUi.allowedOrigins in $file." >&2
    return 0
  fi
  dir="$(dirname "$file")"
  tmp="$(mktemp "$dir/.config.tmp.XXXXXX")"
  if ! write_local_control_ui_origins "$file" "$port" "$tmp" seed; then
    rm -f "$tmp"
    return 0
  fi
  [[ -s "$tmp" ]] || {
    rm -f "$tmp"
    return 0
  }
  chmod 600 "$tmp" 2>/dev/null || true
  mv -f "$tmp" "$file"
}

INSTALL_QUADLET=false
for arg in "$@"; do
  case "$arg" in
    --quadlet) INSTALL_QUADLET=true ;;
    --container) INSTALL_QUADLET=false ;;
  esac
done
if [[ -n "${NOXIL_PODMAN_QUADLET:-}" ]]; then
  case "$NOXIL_PODMAN_QUADLET" in
    1|[yY][eE][sS]|[tT][rR][uU][eE]) INSTALL_QUADLET=true ;;
    0|[nN][oO]|[fF][aA][lL][sS][eE]) INSTALL_QUADLET=false ;;
  esac
fi
if [[ "$INSTALL_QUADLET" == true && "$PLATFORM_NAME" != "Linux" ]]; then
  fail "--quadlet is only supported on Linux with systemd user services."
fi

SEED_GATEWAY_PORT="$HOST_GATEWAY_PORT"
if [[ "$INSTALL_QUADLET" == true ]]; then
  SEED_GATEWAY_PORT="$QUADLET_GATEWAY_PORT"
fi

require_cmd podman
if [[ "$(id -u)" -eq 0 ]]; then
  echo "Run scripts/podman/setup.sh as your normal user so Podman stays rootless." >&2
  exit 1
fi
if [[ "$NOXIL_IMAGE" == "noxil:local" ]] && [[ ! -f "$REPO_PATH/Dockerfile" ]]; then
  echo "Dockerfile not found at $REPO_PATH. Set NOXIL_REPO_PATH to the repo root." >&2
  exit 1
fi
if [[ ! -f "$RUN_SCRIPT_SRC" ]]; then
  echo "Launch script not found at $RUN_SCRIPT_SRC." >&2
  exit 1
fi

if [[ -z "$NOXIL_HOME" ]]; then
  NOXIL_HOME="$(resolve_user_home "$NOXIL_USER")"
fi
if [[ -z "$NOXIL_HOME" ]]; then
  echo "Unable to resolve HOME for user $NOXIL_USER." >&2
  exit 1
fi
if [[ -z "$NOXIL_CONFIG_DIR" ]]; then
  NOXIL_CONFIG_DIR="$NOXIL_HOME/.noxil"
fi
if [[ -z "$NOXIL_WORKSPACE_DIR" ]]; then
  NOXIL_WORKSPACE_DIR="$NOXIL_CONFIG_DIR/workspace"
fi
validate_absolute_path "home directory" "$NOXIL_HOME"
validate_mount_source_path "config directory" "$NOXIL_CONFIG_DIR"
validate_mount_source_path "workspace directory" "$NOXIL_WORKSPACE_DIR"
validate_container_name "$NOXIL_CONTAINER_NAME"
validate_image_name "$NOXIL_IMAGE"
validate_port "gateway host port" "$HOST_GATEWAY_PORT"
validate_port "seed gateway port" "$SEED_GATEWAY_PORT"

install -d -m 700 "$NOXIL_CONFIG_DIR" "$NOXIL_WORKSPACE_DIR"
ensure_private_existing_dir_owned_by_user "config directory" "$NOXIL_CONFIG_DIR"
ensure_private_existing_dir_owned_by_user "workspace directory" "$NOXIL_WORKSPACE_DIR"

NOXIL_IMAGE_APT_PACKAGES="${NOXIL_IMAGE_APT_PACKAGES-${NOXIL_DOCKER_APT_PACKAGES:-}}"
NOXIL_IMAGE_PIP_PACKAGES="${NOXIL_IMAGE_PIP_PACKAGES:-}"
BUILD_ARGS=()
BUILD_GIT_COMMIT="$(noxil_resolve_git_commit "$REPO_PATH")"
BUILD_TIMESTAMP="$(noxil_resolve_build_timestamp)"
BUILD_ARGS+=(--build-arg "NOXIL_BUILD_TIMESTAMP=${BUILD_TIMESTAMP}")
if [[ "$BUILD_GIT_COMMIT" =~ ^[0-9a-fA-F]{40}$ ]]; then
  BUILD_ARGS+=(--build-arg "GIT_COMMIT=${BUILD_GIT_COMMIT}")
fi
if [[ -n "$NOXIL_IMAGE_APT_PACKAGES" ]]; then
  BUILD_ARGS+=(--build-arg "NOXIL_IMAGE_APT_PACKAGES=${NOXIL_IMAGE_APT_PACKAGES}")
fi
if [[ -n "$NOXIL_IMAGE_PIP_PACKAGES" ]]; then
  BUILD_ARGS+=(--build-arg "NOXIL_IMAGE_PIP_PACKAGES=${NOXIL_IMAGE_PIP_PACKAGES}")
fi
if [[ -n "${NOXIL_EXTENSIONS:-}" ]]; then
  BUILD_ARGS+=(--build-arg "NOXIL_EXTENSIONS=${NOXIL_EXTENSIONS}")
fi
if [[ -n "${NOXIL_INSTALL_BROWSER:-}" ]]; then
  BUILD_ARGS+=(--build-arg "NOXIL_INSTALL_BROWSER=${NOXIL_INSTALL_BROWSER}")
fi

if [[ "$NOXIL_IMAGE" == "noxil:local" ]]; then
  echo "Building image $NOXIL_IMAGE ..."
  run_podman_build -t "$NOXIL_IMAGE" -f "$REPO_PATH/Dockerfile" "${BUILD_ARGS[@]+"${BUILD_ARGS[@]}"}" "$REPO_PATH"
else
  if podman image exists "$NOXIL_IMAGE" >/dev/null 2>&1; then
    echo "Using existing image $NOXIL_IMAGE"
  else
    echo "Pulling image $NOXIL_IMAGE ..."
    run_podman_pull "$NOXIL_IMAGE"
  fi
fi

ENV_FILE="$NOXIL_CONFIG_DIR/.env"
if [[ ! -f "$ENV_FILE" ]]; then
  TOKEN="$(generate_token_hex_32)"
  (
    umask 077
    write_file_atomically "$ENV_FILE" 600 <<EOF
NOXIL_GATEWAY_TOKEN=$TOKEN
EOF
  )
  echo "Generated NOXIL_GATEWAY_TOKEN and wrote it to $ENV_FILE"
fi
upsert_env_var "$ENV_FILE" "NOXIL_PODMAN_CONTAINER" "$NOXIL_CONTAINER_NAME"
upsert_env_var "$ENV_FILE" "NOXIL_PODMAN_IMAGE" "$NOXIL_IMAGE"

CONFIG_JSON="$NOXIL_CONFIG_DIR/noxil.json"
if [[ ! -f "$CONFIG_JSON" ]]; then
  (
    umask 077
    write_file_atomically "$CONFIG_JSON" 600 <<JSON
{
  "gateway": {
    "mode": "local",
        "controlUi": {
          "allowedOrigins": [
        "http://127.0.0.1:${SEED_GATEWAY_PORT}",
        "http://localhost:${SEED_GATEWAY_PORT}"
      ]
    }
  }
}
JSON
  )
  echo "Wrote minimal config to $CONFIG_JSON"
fi
seed_local_control_ui_origins "$CONFIG_JSON" "$SEED_GATEWAY_PORT"

if [[ "$INSTALL_QUADLET" == true ]]; then
  QUADLET_DIR="$NOXIL_HOME/.config/containers/systemd"
  QUADLET_DST="$QUADLET_DIR/noxil.container"
  echo "Installing Quadlet to $QUADLET_DST ..."
  mkdir -p "$QUADLET_DIR"
  ensure_safe_existing_dir "quadlet directory" "$QUADLET_DIR"
  NOXIL_HOME_ESCAPED="$(escape_sed_replacement_pipe_delim "$NOXIL_HOME")"
  NOXIL_CONFIG_ESCAPED="$(escape_sed_replacement_pipe_delim "$NOXIL_CONFIG_DIR")"
  NOXIL_WORKSPACE_ESCAPED="$(escape_sed_replacement_pipe_delim "$NOXIL_WORKSPACE_DIR")"
  NOXIL_IMAGE_ESCAPED="$(escape_sed_replacement_pipe_delim "$NOXIL_IMAGE")"
  NOXIL_CONTAINER_ESCAPED="$(escape_sed_replacement_pipe_delim "$NOXIL_CONTAINER_NAME")"
  sed \
    -e "s|{{NOXIL_HOME}}|$NOXIL_HOME_ESCAPED|g" \
    -e "s|{{NOXIL_CONFIG_DIR}}|$NOXIL_CONFIG_ESCAPED|g" \
    -e "s|{{NOXIL_WORKSPACE_DIR}}|$NOXIL_WORKSPACE_ESCAPED|g" \
    -e "s|{{IMAGE_NAME}}|$NOXIL_IMAGE_ESCAPED|g" \
    -e "s|{{CONTAINER_NAME}}|$NOXIL_CONTAINER_ESCAPED|g" \
    "$QUADLET_TEMPLATE" | write_file_atomically "$QUADLET_DST" 644

  if command -v systemctl >/dev/null 2>&1; then
    echo "Reloading and starting user service..."
    if systemctl --user daemon-reload && systemctl --user start noxil.service; then
      echo "Quadlet installed and service started."
    else
      echo "Quadlet installed, but automatic start failed." >&2
      echo "Try: systemctl --user daemon-reload && systemctl --user start noxil.service" >&2
      if command -v loginctl >/dev/null 2>&1; then
        echo "For boot persistence on headless hosts, you may also need: sudo loginctl enable-linger $(whoami)" >&2
      fi
    fi
  else
    echo "systemctl not found; Quadlet installed but not started." >&2
  fi
else
  echo "Container setup complete."
fi

echo
echo "Next:"
echo "  ./scripts/run-noxil-podman.sh launch"
echo "  ./scripts/run-noxil-podman.sh launch setup"
echo "  noxil --container $NOXIL_CONTAINER_NAME dashboard --no-open"
