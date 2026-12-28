#!/bin/bash
# Rebuild the glacier and the light that travels through it.
set -euo pipefail
cd "$(dirname "$0")/.."
uv run sunset/sheets.py "$@"
