#!/bin/bash
# The grass and the little skin, then the snake and the cast in the pool.
#   shed/make.sh [FOLDER]
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
work=../../../.daoyuan/world-map/shed
mkdir -p "$out" "$work"
pnpm exec tsx shed/paint.ts
for name in shed-bank shed; do
  avifenc -y 444 -q 78 --qalpha 89 -s 5 -j 4 --creation-time 1 --modification-time 1 "$work/$name.png" "$out/$name.avif"
done
