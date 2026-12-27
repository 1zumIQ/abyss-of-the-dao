#!/bin/bash
# Makes both films of the sea round the Kun anew, from its waves as they are designed.
#   kun/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Four minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

for film in breach dive; do
  uv run kun/coast.py "$film"
  pnpm exec tsx kun/water/bake.ts "$film"
  uv run kun/films.py "$film" "$@"
done
