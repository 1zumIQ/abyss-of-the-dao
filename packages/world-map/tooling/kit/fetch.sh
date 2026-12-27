#!/bin/bash
# Fetches the originals from which art is made, those of a wonder or of the whole map, from Git LFS.
#   kit/fetch.sh dragon
# Without a word all of them, which are more than a gigabyte. Every download counts against the monthly quota of the
# repository, so nothing else fetches them.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
folder=packages/world-map/tooling/originals${1:+/$1}
if [ ! -d "$folder" ]; then
  echo "There are no originals $1" >&2
  exit 1
fi
exec bash tooling/agent-environment/lfs.sh "$folder"
