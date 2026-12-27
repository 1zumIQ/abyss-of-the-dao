#!/bin/bash
# Draw the procession and the stone in front of it. The arch comes from the neighbouring gate.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-../src/ui/art/wonders}
made=../../../.daoyuan/world-map/wedding
mkdir -p "$out"
pnpm exec tsx wedding/sheet.ts
magick "$made/sheet.png" -resize 33.333333% -blur 0x0.38 -strip -depth 8 png:- \
  | avifenc -s 3 -j 4 -y 444 -q 65 --qalpha 78 --cicp 1/13/6 --stdin --input-format png "$out/wedding.avif"
