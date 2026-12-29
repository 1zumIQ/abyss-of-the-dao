#!/bin/bash
# Take the painted shore, the root in all its drawings and what is drawn apart from it out of the originals, and pack them into the map or into the folder given to look at them there.
set -euo pipefail
cd "$(dirname "$0")/.."
folder="${1:-../src/ui/art/wonders}"
made=../../../.daoyuan/world-map/ginseng
mkdir -p "$folder" "$made"
# Run some commands side by side, and stop if one of them fails.
together() {
  local jobs=()
  for command in "$@"; do $command & jobs+=($!); done
  for job in "${jobs[@]}"; do wait "$job"; done
}
pack() { avifenc -s 4 -j 4 -y "$1" -q "$2" --qalpha "$3" --creation-time 1 --modification-time 1 "$made/$4.png" "$folder/$5.avif" > /dev/null; }
numbers() { avifenc -s 4 -j 4 --cicp 1/13/0 -y 444 -q 70 --creation-time 1 --modification-time 1 "$made/$1.png" "$folder/$2.avif" > /dev/null; }

together "pnpm exec tsx ginseng/draw.ts" "pnpm exec tsx ginseng/draw.ts guides" "uv run python -m ginseng.ground"
uv run python -m ginseng.cels "$@"
together "pack 420 66 90 bank ginseng-bank" "pack 420 56 90 land ginseng-land" "pack 420 60 90 far ginseng-far" "numbers lie ginseng-lie" "pack 444 66 78 rest ginseng-rest" \
  "pack 444 60 74 root-0 ginseng" "pack 444 60 74 root-1 ginseng-later" "pack 444 62 76 props ginseng-props" "pack 444 60 70 dust ginseng-dust"
