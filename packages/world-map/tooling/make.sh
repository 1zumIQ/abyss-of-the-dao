#!/bin/bash
# Makes all art of the map anew from its originals, each part after those from which it follows. Half an hour on an
# M-series Mac. In the end it lists what has come out otherwise than it is committed.
set -euo pipefail
cd "$(dirname "$0")"

for folder in dragon/ruin deer/untouched army/untouched market/tree map map/maps veins city monk dragon kun/body kun deer army alchemy web moons market tenth sunset wedding fox rabbit shed falls hundred bargain bottle feather ape desk chest explosion ginseng gourd suns duel peak; do
  echo "$folder"
  "$folder/make.sh"
done
git status --short -- ../src/ui/art
git -C originals status --short
