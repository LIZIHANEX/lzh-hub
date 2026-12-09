#!/bin/sh
# LZH-hub 0.0.1 POSIX /bin/sh Uninstaller (HarmonyOS PC toybox sh / macOS / Linux)
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

find_node() {
  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi
  for p in \
    "/data/storage/el1/bundle/libs/arm64/node/bin/node" \
    "/usr/local/bin/node" \
    "/opt/homebrew/bin/node" \
    "/usr/bin/node"
  do
    if [ -x "$p" ]; then
      printf '%s\n' "$p"
      return 0
    fi
  done
  return 1
}

NODE_BIN=$(find_node || true)
if [ -z "$NODE_BIN" ]; then
  echo "ERROR: Node.js >= 22 not found." >&2
  exit 1
fi

exec "$NODE_BIN" "$SCRIPT_DIR/scripts/installer.mjs" --action uninstall "$@"
