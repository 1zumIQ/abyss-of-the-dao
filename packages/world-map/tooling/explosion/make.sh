#!/bin/bash
# Lay out the ridge and the drawings of 苏灿灿 and the crater that her spell leaves, and pack them into the map or into the folder given to
# look at them there. The tiles and the map of the changed land always go into the map.
set -euo pipefail
cd "$(dirname "$0")/.."
art="${1:-../src/ui/art}"
folder="$art/wonders"
made=../../../.daoyuan/world-map/explosion
mkdir -p "$folder"
uv run python -m explosion.sheet "$art"
uv run python -m explosion.ground
avifenc -s 4 -j 4 -q 62 -y 420 "$made/ridge.png" "$folder/explosion-ridge.avif"
avifenc -s 4 -j 4 -q 60 -y 420 "$made/ledge.png" "$folder/explosion-ledge.avif"
avifenc -s 4 -j 4 -y 444 -q 62 --qalpha 74 "$made/girl-rest.png" "$folder/explosion-waits.avif"
avifenc -s 4 -j 4 -y 444 -q 58 --qalpha 72 "$made/girl-acts.png" "$folder/explosion.avif"
uv run python -m explosion.crater
uv run python -m explosion.land
# Three numbers for each pixel, which are kept apart (`keep_numbers` in `kit/pictures.py`).
avifenc -s 2 -j 4 --cicp 1/13/0 -y 444 -q 60 "$made/crater.png" "$folder/explosion-crater.avif"
uv run map/changed.py explosion
uv run python -m explosion.maps
uv run map/together.py
