#!/bin/bash
# Makes the four pictures of the dragon's fire anew, from what burns where and from the paintings of its light.
#   dragon/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Two minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm exec tsx dragon/fire/bake.ts
uv run dragon/flames.py eye "$@"
uv run dragon/flames.py ridge "$@"
uv run dragon/light.py glow "$@"
uv run dragon/light.py embers "$@"
