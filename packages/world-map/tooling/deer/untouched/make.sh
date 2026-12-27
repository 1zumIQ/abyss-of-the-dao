#!/bin/bash
# Paints the land over the deer anew as it was before that ever rose, out of its paintings and of all that was placed by
# hand.
#   deer/untouched/make.sh [FOLDER]
# It goes into the sheets of the painting (originals/map/painting), or as one picture for each level into another
# folder, to look at it first. A minute and a half on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

for step in ridges windows stones; do
  uv run "deer/untouched/$step.py"
done
uv run map/levels.py deer/untouched "$@"
