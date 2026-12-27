#!/bin/bash
# Rebuild the studies from the clay model to the first fire. The four levels are previews, not edits to the map.
#   dragon/studies/make.sh
set -euo pipefail
cd "$(dirname "$0")/../.."

uv run dragon/studies/model.py
uv run dragon/studies/body.py
dragon/ruin/make.sh "$PWD/../../../.daoyuan/world-map/dragon/studies/levels"
uv run dragon/ruin/studies.py
uv run dragon/studies/awakening.py
