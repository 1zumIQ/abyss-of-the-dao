#!/bin/bash
# Lay out the ground and the drawings of the chest, and pack them into the map or into the folder given to look at them there.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/chest
mkdir -p "$folder"
uv run python -m chest.ground
uv run python -m chest.sheet
avifenc -s 4 -j 4 -q 66 -y 420 "$made/bed.png" "$folder/chest-bed.avif"
avifenc -s 4 -j 4 -y 444 -q 62 --qalpha 74 "$made/quiet.png" "$folder/chest-quiet.avif"
avifenc -s 4 -j 4 -y 444 -q 58 --qalpha 72 "$made/coffer.png" "$folder/chest.avif"
avifenc -s 4 -j 4 -y 444 -q 58 --qalpha 72 "$made/people.png" "$folder/chest-sisters.avif"
