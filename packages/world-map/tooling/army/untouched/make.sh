#!/bin/bash
# Paints the glacier over the army anew as it was before that was ever bared, out of its paintings and of all that was
# drawn by hand.
#   army/untouched/make.sh [FOLDER]
# It goes into the sheets of the painting (originals/map/painting), and its mist into the originals of the maps
# (originals/map/maps/windows), or as one picture for each level and window into another folder, to look at it first. A
# minute on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

uv run army/untouched/folds.py
uv run army/untouched/windows.py
uv run army/streaks.py
uv run map/levels.py army/untouched "$@"
uv run army/untouched/mist.py "$@"
