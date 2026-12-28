#!/bin/bash
# The shore, the cork and bottle, and the two layers that only the flight needs.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/bottle
mkdir -p "$out" "$made"
pnpm exec tsx bottle/paint.ts
for name in bottle-house bottle-close bottle-glass bottle-answer; do
  avifenc -y 444 -q 58 --qalpha 84 -s 5 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
