#!/bin/bash
# Paint the counter and the chase separately. Only the counter is fetched on a walk through the shops.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/bargain
mkdir -p "$out"
pnpm exec tsx bargain/draw.ts
for name in bargain-stall bargain; do
  avifenc -y 444 -q 63 --qalpha 76 -s 5 -j 4 --creation-time 1 --modification-time 1 "$made/$name.png" "$out/$name.avif"
done
