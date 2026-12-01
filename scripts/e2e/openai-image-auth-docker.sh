#!/usr/bin/env bash
# Bash 5.3+ can deadlock writing heredoc pipes on macOS before the reader starts.
if [[ ${OSTYPE:-} == darwin* && $BASH != /bin/bash ]] && ((BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 3))); then
  exec /bin/bash "$0" "$@"
fi
# Runs a mocked OpenAI image-generation auth smoke inside Docker against the
# package-installed functional E2E image.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
source "$ROOT_DIR/scripts/lib/docker-e2e-image.sh"

IMAGE_NAME="$(docker_e2e_resolve_image "noxil-openai-image-auth-e2e" NOXIL_OPENAI_IMAGE_AUTH_E2E_IMAGE)"
SKIP_BUILD="${NOXIL_OPENAI_IMAGE_AUTH_E2E_SKIP_BUILD:-0}"

docker_e2e_build_or_reuse "$IMAGE_NAME" openai-image-auth "$ROOT_DIR/scripts/e2e/Dockerfile" "$ROOT_DIR" "" "$SKIP_BUILD"
NOXIL_TEST_STATE_SCRIPT_B64="$(docker_e2e_test_state_shell_b64 openai-image-auth empty)"

echo "Running OpenAI image auth Docker E2E..."
# Harness files are mounted read-only; the app under test comes from /app/dist.
docker_e2e_run_logged_with_harness openai-image-auth \
  -e "OPENAI_API_KEY=sk-noxil-image-auth-e2e" \
  -e "NOXIL_QA_ALLOW_LOCAL_IMAGE_PROVIDER=1" \
  -e "NOXIL_TEST_STATE_SCRIPT_B64=$NOXIL_TEST_STATE_SCRIPT_B64" \
  -i "$IMAGE_NAME" bash -lc '
set -euo pipefail
source scripts/lib/noxil-e2e-instance.sh
noxil_e2e_eval_test_state_from_b64 "${NOXIL_TEST_STATE_SCRIPT_B64:?missing NOXIL_TEST_STATE_SCRIPT_B64}"
export NOXIL_SKIP_CHANNELS=1
export NOXIL_SKIP_GMAIL_WATCHER=1
export NOXIL_SKIP_CRON=1
export NOXIL_SKIP_CANVAS_HOST=1

tsx test/e2e/qa-lab/runtime/openai-image-auth-docker-client.ts
'
