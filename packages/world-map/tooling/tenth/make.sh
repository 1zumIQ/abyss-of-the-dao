#!/bin/bash
# Draw the lantern room on its old roof, then the shadows inside the window.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/tenth
mkdir -p "$out" "$made"
pnpm exec tsx tenth/paint.ts
for name in tenth tenth-curtain; do
  avifenc -y 420 -q 70 --qalpha 84 -s 4 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
