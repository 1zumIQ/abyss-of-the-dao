#!/bin/bash
# Makes all maps of what moves in the painting anew: the sea, the effects from afar, the cut-outs, the outlines and the
# maps of the windows.
#   map/maps/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Four minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

uv run map/maps/coast.py
for step in sea effects cutouts fronts motion over_deer; do
  uv run "map/maps/$step.py" "$@"
done
pnpm exec tsx map/maps/ghost-sheet.ts "$@"
