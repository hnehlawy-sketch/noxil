#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
# Exercises package-to-git and git-to-package update channel switching in Docker.
# Both package and git fixtures are derived from the same prepared npm tarball.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/lib/docker-e2e-image.sh"
source "$ROOT_DIR/scripts/lib/frozen-target-compat.sh"
SOURCE_ROOT="${NOXIL_DOCKER_E2E_REPO_ROOT:-$ROOT_DIR}"
# The seed job packages its own checkout; pinned acceptance passes its own SHA.
if [ -z "${NOXIL_SELECTED_SHA:-}" ] && [ -n "${NOXIL_DOCKER_E2E_CHANNEL_SWITCH_SOURCE_SHA:-}" ]; then
  export NOXIL_SELECTED_SHA="$NOXIL_DOCKER_E2E_CHANNEL_SWITCH_SOURCE_SHA"
fi
noxil_resolve_frozen_update_channel_switch_contract "$SOURCE_ROOT"
fixture_pnpm_pin=""
if [ "$NOXIL_FROZEN_TARGET_PACKAGE_TO_GIT_MODE" = detached ]; then
  fixture_pnpm_pin="$(node "$ROOT_DIR/scripts/e2e/lib/update-channel-switch/assertions.mjs" \
    read-source-pnpm-pin "$SOURCE_ROOT" "${NOXIL_SELECTED_SHA:-}")"
fi

IMAGE_NAME="$(docker_e2e_resolve_image "noxil-update-channel-switch-e2e" NOXIL_UPDATE_CHANNEL_SWITCH_E2E_IMAGE)"
SKIP_BUILD="${NOXIL_UPDATE_CHANNEL_SWITCH_E2E_SKIP_BUILD:-0}"
trap 'docker_e2e_cleanup_package_tgz "${PACKAGE_TGZ:-}"' EXIT

PACKAGE_TGZ="$(docker_e2e_prepare_package_tgz update-channel-switch "${NOXIL_CURRENT_PACKAGE_TGZ:-}")"
# Bare lanes mount the package artifact instead of baking app sources into the image.
docker_e2e_package_mount_args "$PACKAGE_TGZ"
NOXIL_TEST_STATE_SCRIPT_B64="$(
  node --import tsx "$ROOT_DIR/scripts/lib/noxil-test-state.mts" shell \
    --label update-channel-switch \
    --scenario update-stable |
    base64 |
    tr -d '\n'
)"

docker_e2e_build_or_reuse "$IMAGE_NAME" update-channel-switch "$ROOT_DIR/scripts/e2e/Dockerfile" "$ROOT_DIR" "bare" "$SKIP_BUILD"

echo "Running update channel switch E2E..."
docker_e2e_run_with_harness \
  -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
  -e NOXIL_SKIP_CHANNELS=1 \
  -e NOXIL_SKIP_PROVIDERS=1 \
  -e NOXIL_FS_SAFE_NATIVE_CONTRACT \
  -e NOXIL_E2E_GIT_CHANNEL_TIMEOUT \
  -e "NOXIL_FROZEN_TARGET_UPDATE_MAIN_TAG=$NOXIL_FROZEN_TARGET_UPDATE_MAIN_TAG" \
  -e "NOXIL_FROZEN_TARGET_PACKAGE_TO_GIT_MODE=$NOXIL_FROZEN_TARGET_PACKAGE_TO_GIT_MODE" \
  -e "NOXIL_FROZEN_TARGET_GIT_TO_PACKAGE_MODE=$NOXIL_FROZEN_TARGET_GIT_TO_PACKAGE_MODE" \
  -e "NOXIL_UPDATE_CHANNEL_SWITCH_FIXTURE_PNPM_PIN=$fixture_pnpm_pin" \
  -e "NOXIL_TEST_STATE_SCRIPT_B64=$NOXIL_TEST_STATE_SCRIPT_B64" \
  "${DOCKER_E2E_PACKAGE_ARGS[@]}" \
  "$IMAGE_NAME" \
  bash -lc 'set -euo pipefail
source scripts/lib/noxil-e2e-instance.sh

export npm_config_loglevel=error
export npm_config_fund=false
export npm_config_audit=false
export npm_config_prefix=/tmp/npm-prefix
export NPM_CONFIG_PREFIX=/tmp/npm-prefix
export PNPM_HOME=/tmp/pnpm-home
export PATH="/tmp/npm-prefix/bin:/tmp/pnpm-home:$PATH"
export CI=true
export NOXIL_NO_ONBOARD=1
export NOXIL_NO_PROMPT=1

package_tgz="${NOXIL_CURRENT_PACKAGE_TGZ:?missing NOXIL_CURRENT_PACKAGE_TGZ}"
git_root="/tmp/noxil-git"
git_mode="${NOXIL_FROZEN_TARGET_PACKAGE_TO_GIT_MODE:?missing package-to-Git contract}"
mkdir -p "$git_root"
# Build the fake git install from the packed package contents, not the checkout.
tar -xzf "$package_tgz" -C "$git_root" --strip-components=1
node scripts/e2e/lib/package-git-fixture.mjs prepare "$git_root"
# Validate the package-derived fixture and prepare its generated build metadata.
node scripts/e2e/lib/update-channel-switch/assertions.mjs prepare-git-fixture \
  "$git_root" "$NOXIL_UPDATE_CHANNEL_SWITCH_FIXTURE_PNPM_PIN"
# Native pnpm does not read npm_config_registry. Use the same candidate registry
# for both lockfile generation and frozen install. npm still uses
# the separate channel-switch registry below.
if [ "$git_mode" = detached ] && [ -n "${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_URL:-}" ]; then
  export PNPM_CONFIG_REGISTRY="$NOXIL_PREPUBLISH_PLUGIN_REGISTRY_URL"
fi
(
  cd "$git_root"
  if [ "$git_mode" = detached ]; then
    # The release builder requires a frozen lockfile for the rewritten fixture manifest.
    fixture_install=(pnpm install --lockfile-only --no-frozen-lockfile --ignore-scripts)
  else
    # The in-place updater needs the fixture runtime and its optional native prebuilds.
    fixture_install=(npm install --omit=dev --no-fund --no-audit)
  fi
  if ! noxil_e2e_maybe_timeout "${NOXIL_E2E_NPM_INSTALL_TIMEOUT:-600s}" "${fixture_install[@]}" >/tmp/noxil-git-install.log 2>&1; then
    noxil_e2e_print_log /tmp/noxil-git-install.log >&2
    exit 1
  fi
)
node scripts/e2e/lib/update-channel-switch/assertions.mjs write-control-ui "$git_root"

git config --global user.email "docker-e2e@noxil.local"
git config --global user.name "Noxil Docker E2E"
git config --global gc.auto 0
git -C "$git_root" init -q
git -C "$git_root" config gc.auto 0
if [ "$git_mode" = detached ]; then
  printf "committed content\n" >"$git_root/operator-update-tracked.txt"
  git -C "$git_root" add -f pnpm-lock.yaml
fi
git -C "$git_root" add -A
git -C "$git_root" add -f dist/control-ui/index.html
git -C "$git_root" commit -qm "test fixture"
fixture_sha="$(git -C "$git_root" rev-parse HEAD)"

pkg_tgz_path="$package_tgz"

package_install_log="/tmp/noxil-update-channel-switch-package-install.log"
if ! noxil_e2e_maybe_timeout "${NOXIL_E2E_NPM_INSTALL_TIMEOUT:-600s}" npm install -g --prefix /tmp/npm-prefix --omit=optional "$pkg_tgz_path" >"$package_install_log" 2>&1; then
  noxil_e2e_print_log "$package_install_log" >&2
  exit 1
fi
package_version="$(node -p "JSON.parse(require(\"node:fs\").readFileSync(\"/tmp/npm-prefix/lib/node_modules/noxil/package.json\", \"utf8\")).version")"
# npm global tarball installs can retain the host platform package even with
# --omit=optional. Relocate any such package so this lane deterministically
# exercises the optional-free JavaScript fallback promised by that install mode.
fs_safe_scope=/tmp/npm-prefix/lib/node_modules/noxil/node_modules/@noxil
for platform_package in "$fs_safe_scope"/fs-safe-*; do
  if [ -d "$platform_package" ]; then
    mv "$platform_package" "$platform_package.omitted"
  fi
done
node scripts/docker/verify-fs-safe-native.mjs \
  --package-root /tmp/npm-prefix/lib/node_modules/noxil \
  --mode fallback
command -v noxil >/dev/null
noxil_e2e_enable_noxil_cli_timeout
# Channel switches install dependencies and swap the whole package inside the
# container, which outgrew the ordinary per-command budget; every other CLI call
# keeps the NOXIL_E2E_COMMAND_TIMEOUT default.
git_channel_timeout="${NOXIL_E2E_GIT_CHANNEL_TIMEOUT:-900s}"

registry_port_file=/tmp/noxil-update-channel-registry.port
registry_log=/tmp/noxil-update-channel-registry.log
registry_pid=""
cleanup_registry() {
  if [ -n "$registry_pid" ]; then
    kill "$registry_pid" 2>/dev/null || true
    wait "$registry_pid" 2>/dev/null || true
  fi
}
trap cleanup_registry EXIT
rm -f "$registry_port_file"
NOXIL_NPM_REGISTRY_DIST_TAGS="latest=0.0.0,beta=$package_version" \
  NOXIL_NPM_REGISTRY_UPSTREAM="${NOXIL_PREPUBLISH_PLUGIN_REGISTRY_URL:-https://registry.npmjs.org}" \
  node scripts/e2e/lib/plugins/npm-registry-server.mjs \
    "$registry_port_file" \
    noxil \
    "$package_version" \
    "$package_tgz" \
    >"$registry_log" 2>&1 &
registry_pid="$!"
for _ in $(seq 1 100); do
  if [ -s "$registry_port_file" ]; then
    break
  fi
  if ! kill -0 "$registry_pid" 2>/dev/null; then
    noxil_e2e_print_log "$registry_log" >&2
    exit 1
  fi
  sleep 0.1
done
if [ ! -s "$registry_port_file" ]; then
  noxil_e2e_print_log "$registry_log" >&2
  echo "Timed out waiting for update-channel npm fixture registry." >&2
  exit 1
fi
export NPM_CONFIG_REGISTRY="http://127.0.0.1:$(cat "$registry_port_file")"
export npm_config_registry="$NPM_CONFIG_REGISTRY"

noxil_e2e_eval_test_state_from_b64 "${NOXIL_TEST_STATE_SCRIPT_B64:?missing NOXIL_TEST_STATE_SCRIPT_B64}"

export NOXIL_GIT_DIR="$git_root"
export NOXIL_UPDATE_DEV_TARGET_REF="$fixture_sha"

echo "==> package refuses main target ($NOXIL_FROZEN_TARGET_UPDATE_MAIN_TAG)"
if main_json="$(noxil update --tag "$NOXIL_FROZEN_TARGET_UPDATE_MAIN_TAG" --yes --json --no-restart)"; then
  echo "Unsupported package target unexpectedly succeeded." >&2
  exit 1
fi
UPDATE_JSON="$main_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-main-refusal
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel stable

echo "==> package stable -> package beta channel"
set +e
# The updater packs the bare override; without a tag npm would pick latest, not the candidate.
beta_json="$(NOXIL_UPDATE_PACKAGE_SPEC=noxil npm_config_tag=beta NPM_CONFIG_TAG=beta \
  noxil update --channel beta --yes --json --no-restart)"
beta_status=$?
set -e
printf "%s\n" "$beta_json"
if [ "$beta_status" -ne 0 ]; then
  exit "$beta_status"
fi
UPDATE_JSON="$beta_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-update beta "$package_version"
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel beta
node scripts/e2e/lib/update-channel-switch/assertions.mjs \
  assert-installed-version \
  /tmp/npm-prefix/lib/node_modules/noxil \
  "$package_version"

status_json="$(noxil update status --json)"
printf "%s\n" "$status_json"
STATUS_JSON="$status_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-status-kind package

assert_package_dry_run() {
  local expected_kind="$1" expected_channel="$2" selection="$3"
  shift 3
  local preview
  preview="$(noxil update --dry-run --json --no-restart "$@")"
  printf "%s\n" "$preview"
  UPDATE_JSON="$preview" node scripts/e2e/lib/update-channel-switch/assertions.mjs \
    assert-dry-run "$expected_kind" "$expected_channel" "$selection"
  node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel dev
}
dev_channel_args=()
echo "==> package dry-run channel and one-off tag precedence"
noxil config set update.channel dev
assert_package_dry_run git dev stored
assert_package_dry_run git dev explicit --channel dev
assert_package_dry_run git dev explicit --channel dev --tag beta
assert_package_dry_run package dev stored --tag beta
assert_package_dry_run package stable explicit --channel stable
printf "retain user notes\n" >"$git_root/operator-update-notes.tmp"
case "$git_mode" in
  in-place)
    echo "==> ordinary untracked files still block in-place Git admission"
    dirty_status=0
    dirty_json="$(noxil update "${dev_channel_args[@]}" --yes --json --no-restart)" || dirty_status=$?
    node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-dirty-exit "$dirty_status"
    UPDATE_JSON="$dirty_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs \
      assert-dirty-update "$git_root" "$fixture_sha"
    rm -- "$git_root/operator-update-notes.tmp"
    dev_channel_args+=(--no-restart)
    ;;
  detached)
    echo "==> detached Git release preserves and excludes local input"
    printf "retain tracked edit\n" >"$git_root/operator-update-tracked.txt"
    # Omit --no-restart so the CLI selects the release now; no managed Gateway runs here.
    ;;
  *) echo "Unknown package-to-Git contract: $git_mode" >&2; exit 1 ;;
esac

echo "==> package -> git dev channel"
set +e
dev_json="$(NOXIL_E2E_COMMAND_TIMEOUT="$git_channel_timeout" noxil update "${dev_channel_args[@]}" --yes --json)"
dev_status=$?
set -e
printf "%s\n" "$dev_json"
if [ "$dev_status" -ne 0 ]; then
  exit "$dev_status"
fi
UPDATE_JSON="$dev_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-update dev
if [ "$git_mode" = detached ]; then
  node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-detached-switch \
    "$git_root" "$NOXIL_STATE_DIR/git-install/noxil" "$fixture_sha"
fi
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-runtime-staging-clean "$git_root"
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel dev

status_json="$(noxil update status --json)"
printf "%s\n" "$status_json"
STATUS_JSON="$status_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-status-kind git

echo "==> git -> package stable channel"
set +e
stable_json="$(NOXIL_E2E_COMMAND_TIMEOUT="$git_channel_timeout" noxil update --channel stable --tag "$pkg_tgz_path" --yes --json --no-restart)"
stable_status=$?
set -e
printf "%s\n" "$stable_json"
if [ "${NOXIL_FROZEN_TARGET_GIT_TO_PACKAGE_MODE:?missing Git-to-package contract}" = refuse ]; then
  # The resident launcher keeps the Git install; the switch must not happen.
  UPDATE_JSON="$stable_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs \
    assert-owner-refusal "$stable_status" "--channel stable"
  node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-runtime-staging-clean "$git_root"
  node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel dev
  status_json="$(noxil update status --json)"
  printf "%s\n" "$status_json"
  STATUS_JSON="$status_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-status-kind git
  echo "OK"
  exit 0
fi
if [ "$stable_status" -ne 0 ]; then
  exit "$stable_status"
fi
UPDATE_JSON="$stable_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-update stable
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-runtime-staging-clean "$git_root"
node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-config-channel stable

status_json="$(noxil update status --json)"
printf "%s\n" "$status_json"
STATUS_JSON="$status_json" node scripts/e2e/lib/update-channel-switch/assertions.mjs assert-status-kind package

echo "OK"
'
