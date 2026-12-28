#!/bin/bash
# Renders the twelve drawings of the leg, in the order in which the foot rises from the ridge.
#   web/make.sh [FOLDER]
set -euo pipefail
cd "$(dirname "$0")/.."

out=${1:-../src/ui/art/wonders}
work=../../../.daoyuan/world-map/web
mkdir -p "$work" "$out"
pnpm exec tsx kit/draw.ts originals/web/leg.svg > "$work/leg.png"
avifenc -j 1 -s 6 -q 71 --qalpha 76 -y 420 "$work/leg.png" "$out/web-leg.avif"
