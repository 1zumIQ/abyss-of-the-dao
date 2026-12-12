#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

readonly -a test_fixture_repositories=(
  'JS-Slash-Runner https://github.com/N0VI028/JS-Slash-Runner.git main'
  'SillyTavern https://github.com/SillyTavern/SillyTavern.git release'
)
readonly -a reference_repositories=(
  'Daoyuan https://github.com/YttriumCarbide/Daoyuan.git v2'
  'ST-Prompt-Template https://github.com/zonde306/ST-Prompt-Template.git main'
  'TauriTavern https://github.com/Darkatse/TauriTavern.git main'
)
readonly -a agent_sdk_repositories=(
  'daoyuan-review-sdk https://github.com/kyriwebblight/daoyuan-review-sdk.git main'
  'daoyuan-wiki-sdk https://github.com/kyriwebblight/daoyuan-wiki-sdk.git main'
)

is_git_checkout() {
  git -C "$1" rev-parse --resolve-git-dir .git >/dev/null 2>&1
}

ensure_repositories() {
  local required="$1"
  shift
  local entry directory url branch destination
  for entry in "$@"; do
    read -r directory url branch <<<"$entry"
    destination="$AGENT_ENV_ROOT/third-party/$directory"
    if is_git_checkout "$destination"; then
      agent_log "reusing third-party/$directory"
    elif [[ -e "$destination" ]]; then
      agent_fail "third-party/$directory exists but is not a Git checkout; inspect it before retrying"
    else
      mkdir -p "$AGENT_ENV_ROOT/third-party"
      agent_log "cloning third-party/$directory ($branch)"
      if [[ "$required" == 'true' ]]; then
        git clone --single-branch --branch "$branch" "$url" "$destination"
      elif ! git -c credential.helper= -c 'credential.helper=!gh auth git-credential' \
        clone --single-branch --branch "$branch" "$url" "$destination"; then
        agent_log "skipping optional third-party/$directory: no access"
      fi
    fi
  done
}

case "${1:-}" in
  --test-fixtures)
    ensure_repositories true "${test_fixture_repositories[@]}"
    ;;
  --all)
    ensure_repositories true "${test_fixture_repositories[@]}" "${reference_repositories[@]}"
    agent_require_command gh
    ensure_repositories false "${agent_sdk_repositories[@]}"
    ;;
  *)
    agent_fail 'use --test-fixtures or --all'
    ;;
esac
