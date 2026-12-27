#!/bin/bash
# Makes the films of the sea round the Kun anew, from the waves as they are designed to the files in the map's art.
#   packages/world-map/tooling/kun/make.sh [breach] [dive]
# About three minutes for both on an M-series Mac. It needs Xcode, uv, and ffmpeg with SVT-AV1 and x265.
set -euo pipefail
cd "$(dirname "$0")"
made=../../../../.daoyuan/world-map/kun
films=("$@")
[ $# -gt 0 ] || films=(breach dive)

pnpm exec tsx leap.ts
# With their whole paths, for the program finds its shaders beside its own source.
xcrun swiftc -O -o "$made/water" "$PWD"/water/*.swift
for film in "${films[@]}"; do
  uv run coast.py "$film"
  "$made/water" bake "$film"
  uv run films.py "$film"
done
