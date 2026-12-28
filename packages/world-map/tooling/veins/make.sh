#!/bin/bash
# Makes the three sheets of the nine veins anew, from the paintings of their rock and from what was traced over the map.
#   veins/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. A quarter of a minute on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

uv run veins/stone.py "$@"
uv run veins/light.py "$@"
