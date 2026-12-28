#!/bin/bash
# Only the young ape is visible on approach.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/ape
mkdir -p "$out"
pnpm exec tsx ape/draw.ts
for name in ape ape-hand; do
  avifenc -y 444 -q 62 --qalpha 72 -s 5 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
