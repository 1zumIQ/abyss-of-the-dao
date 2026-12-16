#!/usr/bin/env bash
# Download the pinned browsers while apt installs their system libraries.
# Benchmark jobs use full Chromium, whereas Check uses its headless shell.
set -euo pipefail
options=()
if [[ ${1:-} == --only-shell ]]; then
  options+=(--only-shell)
  shift
fi
pnpm exec playwright install-deps "$@" &
deps=$!
# Defer host validation until both installs finish. The second install reuses
# the downloaded executables and runs Playwright's normal dependency checks.
download=0
PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 pnpm exec playwright install "${options[@]}" "$@" || download=$?
wait "$deps"
if ((download)); then exit "$download"; fi
pnpm exec playwright install "${options[@]}" "$@"
