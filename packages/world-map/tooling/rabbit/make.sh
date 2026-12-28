#!/bin/bash
# Draw the rabbit, mortar and ice blossoms on one transparent sheet.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
mkdir -p "$out"
pnpm exec tsx rabbit/draw.ts
avifenc -y 420 -q 61 --qalpha 66 -s 4 -j 4 --creation-time 1 --modification-time 1 \
  ../../../.daoyuan/world-map/rabbit/sheet.png "$out/rabbit.avif"
