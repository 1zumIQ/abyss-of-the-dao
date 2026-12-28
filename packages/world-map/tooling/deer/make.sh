#!/bin/bash
# Makes all art of the deer anew, from its paintings to the files that the map shows.
#   deer/make.sh [body] [ground] [rise] [lie] [wake] [land] [times]
# Without a word all of it, in about ten minutes on an M-series Mac. It always goes into the map's art. To look at
# something there first, run the step that makes it with a folder (README.md).
set -euo pipefail
cd "$(dirname "$0")/.."

if [ $# -eq 0 ]; then
  deer/make.sh body
  # None of these three needs another, so they run at the same time.
  printf '%s\n' 'ground rise' 'lie wake' 'land' | xargs -P 3 -L 1 deer/make.sh
  exec deer/make.sh times
fi

blender=$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)
steps() { for step in "$@"; do uv run "deer/$step.py"; done; }

for stage in "$@"; do
  case $stage in
    # What it consists of, and the land in which it stands.
    body) steps foreground lands pieces relief carried ;;
    # The ground that it breaks as it rises for the first time.
    ground)
      steps clods loosen
      "$blender" -b --factory-startup --python-exit-code 1 -P kit/physics.py -- deer | grep moved
      steps weigh
      ;;
    rise | lie | wake)
      uv run deer/frames.py "$stage"
      uv run deer/pops.py "$stage"
      uv run deer/dust.py "$stage"
      pnpm exec tsx kit/clouds/bake.ts deer "$stage"
      uv run deer/films.py "$stage"
      ;;
    # The land on which it sleeps.
    land)
      steps resting land
      uv run map/changed.py deer
      uv run map/together.py
      steps maps pictures measures
      ;;
    # When each spot of the ground changes, for which all three films have to be there.
    times) steps times ;;
    *)
      echo "There is no stage $stage" >&2
      exit 1
      ;;
  esac
done
