#!/bin/bash
# Paints the carp of 青音湖, with its fins apart for their strokes.
#   moons/make.sh [FOLDER]
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/moons
mkdir -p "$out" "$made"
pnpm exec tsx moons/paint.ts > "$made/carp.png"
avifenc -y 444 -q 75 --qalpha 86 -s 4 -j 4 --creation-time 1 --modification-time 1 "$made/carp.png" "$out/moons-carp.avif"
