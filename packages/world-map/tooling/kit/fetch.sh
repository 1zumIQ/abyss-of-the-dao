#!/bin/bash
# Fetches the originals from which art is made, those of a wonder or of the whole map, from Git LFS.
#   kit/fetch.sh dragon
#   kit/fetch.sh takes/army
# Without a word all from which something is made. The takes and the first repairs of the map (`mends`) are several
# gigabytes more, only there to look at, and come only by their name. Every download counts against the monthly quota of the repository, so nothing else fetches
# them.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
originals=packages/world-map/tooling/originals
if [ $# -gt 0 ]; then
  folders=("$originals/$1")
else
  folders=()
  for folder in "$originals"/*/; do
    case $(basename "$folder") in takes | mends) ;; *) folders+=("${folder%/}") ;; esac
  done
fi
for folder in "${folders[@]}"; do
  if [ ! -d "$folder" ]; then
    echo "There are no originals ${folder#"$originals/"}" >&2
    exit 1
  fi
  bash tooling/agent-environment/lfs.sh "$folder"
done
