#!/bin/bash
# Lay the painted saddle into its valley, cut out the drawings of the pilgrim and the golden figure, and pack them into the map or into the folder given to look at them there. No painter is called.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/suns
mkdir -p "$folder" "$made"
# What the saddle and the figures become does not depend on each other.
uv run python -m suns.saddle &
saddle=$!
uv run python -m suns.giant whole &
giant=$!
uv run python -m suns.giant arms "$@" &
arms=$!
uv run python -m suns.guides
uv run python -m suns.cels "$@"
wait "$saddle"
wait "$giant"
wait "$arms"
avifenc -s 4 -j 4 -y 444 -q 60 --qalpha 72 "$made/stone.png" "$folder/suns-stone.avif"
avifenc -s 4 -j 4 -y 444 -q 58 --qalpha 72 "$made/pilgrim.png" "$folder/suns.avif"
avifenc -s 4 -j 4 -q 60 -y 420 "$made/saddle.png" "$folder/suns-saddle.avif"
avifenc -s 4 -j 4 -q 54 -y 444 --cicp 1/13/0 "$made/light.png" "$folder/suns-light.avif"
avifenc -s 4 -j 4 -q 54 -y 444 --cicp 1/13/0 "$made/form.png" "$folder/suns-form.avif"
avifenc -s 4 -j 4 -y 444 -q 60 --qalpha 74 "$made/giant.png" "$folder/suns-giant.avif"
avifenc -s 4 -j 4 -q 52 -y 444 --cicp 1/13/0 "$made/melt.png" "$folder/suns-melt.avif"
avifenc -s 4 -j 4 -y 444 -q 58 --qalpha 72 "$made/arms.png" "$folder/suns-arms.avif"
