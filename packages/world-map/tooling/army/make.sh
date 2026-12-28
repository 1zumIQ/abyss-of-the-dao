#!/bin/bash
# Makes all art of the army in the glacier anew, from its paintings to the files that the map shows.
#   army/make.sh [land] [fall]
# Without a word both, in about five minutes on an M-series Mac. `untouched/make.sh` has to have painted the glacier over
# it, and the map's tiles have to have been cut from that (`map/make.sh`). It always goes into the map's art. To look at
# something there first, run the step that makes it with a folder (README.md).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -eq 0 ]; then
  exec army/make.sh land fall
fi

blender=$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)
steps() { for step in "$@"; do uv run "army/$step.py"; done; }

for stage in "$@"; do
  case $stage in
    # The land that the ice leaves behind.
    land)
      uv run army/wall.py wall
      steps land
      uv run map/changed.py army
      uv run map/together.py
      steps maps pictures spears
      ;;
    # How the ice comes down over that.
    fall)
      steps slabs fall
      "$blender" -b --factory-startup --python-exit-code 1 -P kit/physics.py -- army | grep moved
      steps frames pops snow
      pnpm exec tsx kit/clouds/bake.ts army fall
      steps films times
      ;;
    *)
      echo "There is no stage $stage" >&2
      exit 1
      ;;
  esac
done
