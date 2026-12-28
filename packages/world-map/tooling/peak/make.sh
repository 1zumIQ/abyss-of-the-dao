#!/bin/bash
# Cut the two pines and their peak, then lay in the clouds, the shadow and the stone feet.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:-../src/ui/art/wonders}"
mkdir -p "$out"
pnpm exec tsx peak/paint.ts "$out"
