#!/bin/bash
# Paints the ruin of the dragon into the land anew, out of its paintings and of all that was placed by hand.
#   dragon/ruin/make.sh [FOLDER]
# It goes into the sheets of the painting (originals/map/painting), or as one picture for each level into another
# folder, to look at it first. Two minutes on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

for step in design bury windows foreleg tail finish; do
  uv run "dragon/ruin/$step.py"
done
uv run map/levels.py dragon/ruin "$@"
