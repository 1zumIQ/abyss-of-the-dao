#!/bin/bash
# Makes the films of the sea round the Kun anew, from the leap in the map's own code to the files in its art.
#   packages/world-map/tooling/kun/make.sh [breach] [dive]
# About a quarter of an hour for each on an M-series Mac. It needs Xcode, uv, and ffmpeg with SVT-AV1 and x265.
set -euo pipefail
cd "$(dirname "$0")"
made=../../../../.daoyuan/world-map/kun
films=("$@")
[ $# -gt 0 ] || films=(breach dive)

mkdir -p "$made"
pnpm exec tsx poses.ts
uv run fins.py
# With their whole paths, for the program finds its shaders and settings beside its own source.
xcrun swiftc -O -o "$made/sea" "$PWD"/simulation/*.swift
for film in "${films[@]}"; do
  uv run coast.py "$film"
  "$made/sea" bake "$film"
  uv run drops.py "$film"
  uv run films.py "$film"
done
