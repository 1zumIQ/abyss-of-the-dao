#!/bin/bash
# Continue the cliff behind the cut, and the pool beneath it.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
mkdir -p "$out"
pnpm exec tsx falls/paint.ts "$out"
