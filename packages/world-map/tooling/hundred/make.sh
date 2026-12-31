#!/bin/bash
# Paint the extra room and pack its light map underneath it.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/hundred
mkdir -p "$out" "$made"
pnpm exec tsx hundred/paint.ts
avifenc -y 444 -q 78 --qalpha 86 -s 4 -j 4 --creation-time 1 --modification-time 1 "$made/hundred.png" "$out/hundred.avif"
