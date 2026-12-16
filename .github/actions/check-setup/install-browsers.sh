#!/usr/bin/env bash
# Download the pinned browsers while apt installs their system libraries.
# Benchmark jobs use full Chromium, whereas Check uses its headless shell.
set -euo pipefail
options=()
if [[ ${1:-} == --only-shell ]]; then
  options+=(--only-shell)
  shift
fi
install_system_dependencies() {
  # The hosted image also registers third-party feeds. A 403 from one of
  # them can block apt update even though Playwright uses only Ubuntu.
  if [[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]]; then
    for source in /etc/apt/sources.list.d/ubuntu.{sources,list} /etc/apt/sources.list; do
      [[ -r "$source" ]] || continue
      grep -Eq '^(Types:|deb)[[:space:]]' "$source" || continue
      config=$(sudo mktemp /etc/apt/apt.conf.d/99-playwright-XXXXXXXX)
      trap 'sudo unlink "$config"' EXIT
      # Keep the image's mirrors and signing keys. Limit this override to
      # the dependency install on this job's disposable VM.
      printf 'Dir::Etc::SourceList "%s";\nDir::Etc::SourceParts "-";\nAcquire::Languages "none";\n' "$source" \
        | sudo tee "$config" >/dev/null
      break
    done
  fi
  pnpm exec playwright install-deps "$@"
}

install_system_dependencies "$@" &
deps=$!
# Defer host validation until both installs finish. The second install reuses
# the downloaded executables and runs Playwright's normal dependency checks.
download=0
PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1 pnpm exec playwright install "${options[@]}" "$@" || download=$?
wait "$deps"
if ((download)); then exit "$download"; fi
pnpm exec playwright install "${options[@]}" "$@"
