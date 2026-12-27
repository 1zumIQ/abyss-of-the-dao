#!/bin/bash
# Makes all art of the deer anew, from its paintings to the files that the map shows.
#   packages/world-map/tooling/deer/make.sh [body] [ground] [rise] [lie] [wake] [land] [times]
# Without a word all of it, in about eleven minutes on an M-series Mac. It needs uv, Blender, the Chromium of Playwright,
# ffmpeg with SVT-AV1 and x265, and the paintings (see README.md).
set -euo pipefail
cd "$(dirname "$0")"

if [ $# -eq 0 ]; then
  ./make.sh body
  # None of these three needs another, so they run at the same time.
  printf '%s\n' 'ground rise' 'lie wake' 'land' | xargs -P 3 -L 1 ./make.sh
  exec ./make.sh times
fi

blender=$(command -v blender || echo /Applications/Blender.app/Contents/MacOS/Blender)
steps() { for step in "$@"; do uv run deer.py "$step"; done; }

pnpm exec tsx known.ts
for stage in "$@"; do
  case $stage in
    # What it consists of, and the land in which it stands.
    body) steps foreground lands pieces relief carried ;;
    # The ground that it breaks as it rises for the first time.
    ground)
      steps clods loosen
      "$blender" -b --factory-startup --python-exit-code 1 -P physics.py | grep moved
      steps weigh
      ;;
    rise | lie | wake)
      uv run deer.py frames "$stage"
      uv run deer.py pops "$stage"
      uv run deer.py dust "$stage"
      pnpm exec tsx dust/bake.ts "$stage"
      uv run deer.py films "$stage"
      ;;
    # The land on which it sleeps.
    land) steps resting land changed maps pictures measures ;;
    # When each spot of the ground changes, for which all three films have to be there.
    times) steps times ;;
    *)
      echo "There is no stage $stage" >&2
      exit 1
      ;;
  esac
done
