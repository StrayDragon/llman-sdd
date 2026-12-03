#!/usr/bin/env bash
set -euo pipefail
target="${1:-llmanspec/specs}"
if [[ ! -d "$target" ]]; then
  echo "specs dir not found: $target" >&2
  exit 1
fi
if [[ "${CI:-}" == "" && -t 0 ]]; then
  bun apps/cli/src/main.ts spec migrate-native "$target"
else
  bun apps/cli/src/main.ts spec migrate-native --yes "$target"
fi
echo "migrate done — run \`llman-sdd validate --specs --strict\` to verify"
