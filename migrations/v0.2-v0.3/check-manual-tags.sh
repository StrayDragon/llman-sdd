#!/usr/bin/env bash
# Note: after upgrading, `llman-sdd validate --all` is the authoritative gate
set -euo pipefail
root="${1:-.}"
specs="$root/llmanspec/specs"
if [ ! -d "$specs" ]; then
  echo "no llmanspec/specs under $root (nothing to check)" >&2
  exit 0
fi
hits=$(grep -rnE '^[[:space:]]*@.*@manual' "$specs" --include='*.feature' || true)
if [ -n "$hits" ]; then
  echo "residual @manual tags found (removed in 0.3.0):" >&2
  echo "$hits" >&2
  exit 1
fi
echo "OK: no @manual tags under $specs"
