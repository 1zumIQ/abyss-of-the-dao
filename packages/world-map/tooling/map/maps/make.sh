#!/bin/bash
# Makes all maps of what moves in the painting anew: the sea, the effects from afar, the cut-outs, the outlines and the
# maps of the windows.
#   map/maps/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Four minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

uv run map/maps/coast.py
uv run map/maps/sea.py "$@"
uv run map/maps/effects.py "$@"
uv run map/maps/cutouts.py "$@"
uv run map/maps/fronts.py "$@"
uv run map/maps/motion.py "$@"
# The land over the deer was painted anew after the maps of the two wide windows over it were made.
uv run deer/untouched_maps.py ../../../.daoyuan/world-map/map/maps/motion "${1:-../src/ui/art}/motion"
