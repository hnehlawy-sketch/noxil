#!/usr/bin/env bash
set -euo pipefail

export HOME=/tmp/noxil-docker-selected-plugins
export NOXIL_STATE_DIR="$HOME/.noxil"
export NOXIL_CONFIG_PATH="$NOXIL_STATE_DIR/noxil.json"
export NOXIL_DISABLE_BUNDLED_SOURCE_OVERLAYS=1

mkdir -p "$NOXIL_STATE_DIR"
node --input-type=module <<'NODE'
import fs from "node:fs";

const entries = Object.fromEntries(
  ["clickclack", "slack", "msteams", "whatsapp"].map((id) => [id, { enabled: true }]),
);
fs.writeFileSync(
  process.env.NOXIL_CONFIG_PATH,
  `${JSON.stringify({ plugins: { entries } }, null, 2)}\n`,
  { mode: 0o600 },
);
NODE

for plugin_id in clickclack slack msteams whatsapp clawrouter; do
  node /app/noxil.mjs plugins inspect "$plugin_id" --runtime --json \
    >"/tmp/noxil-${plugin_id}-inspect.json"
done

node /noxil-e2e/assertions.mjs
