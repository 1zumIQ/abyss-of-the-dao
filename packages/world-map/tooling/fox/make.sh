#!/bin/bash
# Pack the resting poses and the three attempts.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-../src/ui/art/wonders}
made=../../../.daoyuan/world-map/fox
mkdir -p "$out"
pnpm exec tsx fox/sheet.ts
avifenc -s 4 -j 4 -y 444 -q 65 --qalpha 77 "$made/cub.png" "$out/fox-cub.avif"
avifenc -s 4 -j 4 -y 444 -q 68 --qalpha 84 "$made/sheet.png" "$out/fox.avif"
