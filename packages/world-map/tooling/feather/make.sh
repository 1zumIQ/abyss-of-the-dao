#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/feather
mkdir -p "$out" "$made"
pnpm exec tsx feather/paint.ts
for name in feather-bend feather-abyss feather-sage; do
  avifenc -y 444 -q 61 --qalpha 84 -s 5 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
