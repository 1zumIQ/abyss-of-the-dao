#!/bin/bash
# Rebuild the alchemy house and the sheet it wakes with.
set -euo pipefail
cd "$(dirname "$0")/.."
uv run alchemy/sheets.py "$@"
