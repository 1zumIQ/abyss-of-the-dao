#!/bin/bash
# Lay out the roughs, the ground and all drawings of the scene at the gourd, and pack them into the map or into the folder given to look at them there.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/gourd
mkdir -p "$folder"
pnpm exec tsx gourd/layout.ts
uv run python -m gourd.ground
uv run python -m gourd.sheet "$@"
avifenc -s 4 -j 4 -q 62 -y 420 "$made/wide.png" "$folder/gourd-wide.avif"
avifenc -s 4 -j 4 -q 68 -y 420 "$made/near.png" "$folder/gourd-near.avif"
avifenc -s 4 -j 4 -q 60 --qalpha 60 -y 420 "$made/dragon.png" "$folder/gourd-dragon.avif"
avifenc -s 4 -j 4 -y 444 -q 74 --qalpha 80 "$made/quiet.png" "$folder/gourd-quiet.avif"
avifenc -s 4 -j 4 -y 444 -q 66 --qalpha 76 "$made/play.png" "$folder/gourd.avif"
