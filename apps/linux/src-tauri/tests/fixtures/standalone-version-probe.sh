#!/bin/sh
[ "$HOME" = "$NOXIL_STATE_DIR" ] || exit 1
[ "$HOME" = "$TMPDIR" ] || exit 2
[ "$HOME" = "$TMP" ] || exit 3
[ "$HOME" = "$TEMP" ] || exit 4
[ "$NOXIL_CONFIG_PATH" = "$HOME/noxil.json" ] || exit 5
[ -z "${CODEX_HOME-}" ] || exit 6
[ "$#" = 1 ] && [ "$1" = --version ] || exit 7
printf 'synthetic probe\n' > "$HOME/probe-ran"
printf 'Noxil 2026.10.1\n'
