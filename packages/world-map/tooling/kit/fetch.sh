#!/bin/bash
# Fetch private originals for one folder (kit/fetch.sh dragon) or the whole map (kit/fetch.sh).
set -euo pipefail
cd "$(dirname "$0")/.."

# Only an explicit art rebuild needs access to the private submodule.
GIT_LFS_SKIP_SMUDGE=1 git submodule update --init --checkout -- originals
cd originals
include='*'
if [[ -n "${1:-}" ]]; then
  if [[ ! -d "$1" ]]; then
    echo "There are no originals for $1" >&2
    exit 1
  fi
  include="${1%/}/**"
fi
exec git lfs pull --include="$include" --exclude=''
