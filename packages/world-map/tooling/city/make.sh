#!/bin/bash
# Makes the three sheets of the buried city anew, from its paintings and from what was traced on them.
#   city/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. Ten seconds on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/.."

uv run city/ruins.py "$@"
uv run city/restored.py "$@"
uv run city/times.py "$@"
