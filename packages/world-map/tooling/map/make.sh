#!/bin/bash
# Cuts the painting into all tiles of the map, and makes the two pictures beside them.
#   map/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Seven minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

uv run map/tiles.py "$@"
uv run map/pictures.py thumbnail "$@"
uv run map/pictures.py wanderer "$@"
