#!/bin/bash
# Makes both films of the sea round the Kun anew, from its waves as they are designed.
#   kun/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Both are made at once, in about five minutes on
# an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

film() {
  uv run kun/coast.py "$1"
  pnpm exec tsx kun/water/bake.ts "$1"
  uv run kun/films.py "$@"
}
film breach "$@" &
breach=$!
film dive "$@"
wait "$breach"
