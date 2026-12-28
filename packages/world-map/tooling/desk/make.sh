#!/bin/bash
# The two paintings and the world tile stay in the first sheet. Only a hand over the brush needs the second.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/desk
mkdir -p "$out"
pnpm exec tsx desk/paint.ts
pnpm exec tsx desk/hand.ts
for name in desk desk-hand; do
  avifenc -y 444 -q 70 --qalpha 80 -s 5 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
