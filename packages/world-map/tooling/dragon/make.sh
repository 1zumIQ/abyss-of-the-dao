#!/bin/bash
# Makes the four pictures of the dragon's fire anew, from what burns where and from the paintings of its light.
#   packages/world-map/tooling/dragon/make.sh
# Two minutes on an M-series Mac. It needs uv, the Chromium of Playwright, and the paintings (see README.md).
set -euo pipefail
cd "$(dirname "$0")"

pnpm exec tsx fire/bake.ts
uv run flames.py eye
uv run flames.py ridge
uv run light.py glow
uv run light.py embers
