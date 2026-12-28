#!/bin/bash
# Draw and pack the monk and the paving, into the map or into the folder given to look at them there first.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/monk
mkdir -p "$folder"
pnpm exec tsx monk/draw.ts
avifenc -s 4 -j 4 -q 66 --qalpha 76 -y 420 "$made/sheet.png" "$folder/monk.avif"
dwebp -quiet originals/monk/gate.webp -o "$made/gate.png"
avifenc -s 4 -j 4 -q 64 -y 420 "$made/gate.png" "$folder/monk-gate.avif"
