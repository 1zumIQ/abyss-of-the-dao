#!/bin/bash
# Paint the four new squares and their motion window into originals/map, or into a folder to compare them first.
set -euo pipefail
cd "$(dirname "$0")/../.."
pnpm exec tsx market/tree/paint.ts "$@"
