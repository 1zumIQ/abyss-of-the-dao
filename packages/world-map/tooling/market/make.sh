#!/bin/bash
# The lamps and the traders have different scales on the map and arrive at different times.
set -euo pipefail
cd "$(dirname "$0")/.."
out=${1:-../src/ui/art/wonders}
made=../../../.daoyuan/world-map/market
mkdir -p "$out"
pnpm exec tsx market/sheet.ts
pack() {
  magick "$made/market.webp" -crop "$1" +repage -resize "$2" -strip -depth 8 png:- \
    | avifenc -s 3 -j 4 -y 444 -q 60 --qalpha 74 --cicp 1/13/6 --stdin --input-format png "$out/market-$3.avif"
}
pack 1536x384+0+0 768x lamps
pack 1536x3840+0+384 512x porters
