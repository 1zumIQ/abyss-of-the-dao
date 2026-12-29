#!/bin/bash
# Works out the maps of the red dusk, the sheet of weapons, the ground under the eight swords and the sheets of dust, clouds and brush strokes, and packs them into the map or into the folder given to look at them there. No painter is called.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/duel
mkdir -p "$folder"
uv run python -m duel.dusk
uv run python -m duel.sheet
uv run python -m duel.bare
uv run python -m duel.dust
uv run python -m duel.sky
avifenc --cicp 1/13/0 -y 444 -q 60 -s 3 -j 4 "$made/dusk.png" "$folder/duel-dusk.avif" >/dev/null
avifenc -y 400 -q 70 -s 3 -j 4 "$made/shafts.png" "$folder/duel-shafts.avif" >/dev/null
avifenc -y 444 -q 66 --qalpha 80 -s 3 -j 4 "$made/arms.png" "$folder/duel-arms.avif" >/dev/null
avifenc -y 400 -q 70 -s 3 -j 4 "$made/relief.png" "$folder/duel-relief.avif" >/dev/null
avifenc -y 444 -q 66 --qalpha 80 -s 3 -j 4 "$made/bare.png" "$folder/duel-bare.avif" >/dev/null
avifenc -y 400 -q 62 -s 3 -j 4 "$made/dust.png" "$folder/duel-dust.avif" >/dev/null
avifenc -y 400 -q 58 -s 3 -j 4 "$made/clouds.png" "$folder/duel-clouds.avif" >/dev/null
avifenc -y 400 -q 58 -s 3 -j 4 "$made/strokes.png" "$folder/duel-strokes.avif" >/dev/null
