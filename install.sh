#!/bin/sh
# LZH-hub 0.0.2 POSIX /bin/sh Installer (HarmonyOS PC toybox sh / macOS / Linux)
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
  echo "ERROR: Node.js >= 22 not found (checked PATH and HarmonyOS default node path)." >&2
  exit 1
fi

if ! "$NODE_BIN" -e 'process.exit(parseInt(process.versions.node,10)>=22?0:1)'; then
  NODE_VER=$("$NODE_BIN" -v 2>/dev/null || printf 'unknown')
  printf 'ERROR: Node.js >= 22 required, found %s\n' "$NODE_VER" >&2
  exit 1
fi

exec "$NODE_BIN" "$SCRIPT_DIR/scripts/installer.mjs" --action install --node-path "$NODE_BIN" "$@"
