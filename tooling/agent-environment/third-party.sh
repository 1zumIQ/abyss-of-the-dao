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

primary_checkout=''

ensure_repositories() {
  local required="$1"
  shift
  local entry directory url branch destination primary
  local -a clone
  for entry in "$@"; do
    read -r directory url branch <<<"$entry"
    destination="third-party/$directory"
    if [[ -e "$destination" ]]; then
      git rev-parse --resolve-git-dir "$destination/.git" >/dev/null 2>&1 \
        || agent_fail "$destination exists but is not a Git checkout. Inspect it before retrying."
      agent_log "reusing $destination"
      continue
    fi

    if [[ -z "$primary_checkout" ]]; then
      # Git lists the primary checkout first, even from a linked worktree.
      IFS= read -r -d '' primary_checkout < <(git worktree list --porcelain -z)
      primary_checkout="${primary_checkout#worktree }"
    fi
    clone=(clone --origin origin --single-branch --branch "$branch")
    primary="$primary_checkout/$destination"
    if [[ -e "$primary/.git" ]] \
      && git --git-dir="$primary/.git" show-ref --verify --quiet "refs/heads/$branch"; then
      agent_log "cloning $destination ($branch) from the primary checkout"
      # A local path lets Git hard-link objects or copy them across filesystems.
      git "${clone[@]}" "$primary" "$destination"
      git -C "$destination" remote set-url origin "$url"
      continue
    fi

    agent_log "cloning $destination ($branch) from GitHub"
    clone+=("$url" "$destination")
    if [[ "$required" == 'true' ]]; then
      git "${clone[@]}"
    else
      agent_require_command gh
      git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "${clone[@]}" \
        || agent_log "skipping optional $destination: no access"
    fi
  done
}

case "${1:-}" in
  --test-fixtures)
    ensure_repositories true "${test_fixture_repositories[@]}"
    ;;
  --all)
    ensure_repositories true "${test_fixture_repositories[@]}" "${reference_repositories[@]}"
    ensure_repositories false "${agent_sdk_repositories[@]}"
    ;;
  *)
    agent_fail 'use --test-fixtures or --all'
    ;;
esac
