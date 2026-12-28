#!/bin/bash
# Makes both pictures of the Kun itself anew, from its four paintings.
#   kun/body/make.sh [FOLDER]
# They go into the map's art, or into another folder to look at them first. A few seconds on an M-series Mac.
set -euo pipefail
cd "$(dirname "$0")/../.."

uv run kun/body/sheets.py skin "$@"
uv run kun/body/sheets.py deep "$@"
