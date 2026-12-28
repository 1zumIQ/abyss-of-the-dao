#!/bin/bash
# Makes all art of the map anew from its originals, each part after those from which it follows. Half an hour on an
# M-series Mac. In the end it lists what has come out otherwise than it is committed.
set -euo pipefail
cd "$(dirname "$0")"

for folder in dragon/ruin deer/untouched army/untouched map map/maps veins city dragon kun/body kun deer army; do
  echo "$folder"
  "$folder/make.sh"
done
git status --short -- ../src/ui/art originals
