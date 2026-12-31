#!/usr/bin/env bash
# Download the Git LFS files of this checkout that are still pointers.
#
# .lfsconfig keeps clones, checkouts and pulls from downloading them, because
# every download counts against the repository owner's monthly LFS bandwidth.
# Bootstrap and the Wiki build run this script instead. It asks GitHub without
# credentials, whatever the remote is: the repository is public, and the Git
# proxy of a cloud session may not serve the LFS API.

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

repository='1zumIQ/abyss-of-the-dao'

pointers() {
  git ls-files -z ':(attr:filter=lfs)' \
    | xargs -0 grep -lsE '^version https://git-lfs\.github\.com/spec/v1$' /dev/null || true
}

# The media host serves the LFS files of pushed commits as plain downloads.
download_media() {
  local commit temporary file
  commit="$(git rev-parse HEAD)"
  temporary="$(mktemp -d)"
  while IFS= read -r file; do
    printf 'url = "https://media.githubusercontent.com/media/%s/%s/%s"\noutput = "%s/files/%s"\n' \
      "$repository" "$commit" "${file// /%20}" "$temporary" "$file" >>"$temporary/downloads"
    printf '%s  %s\n' "$(sed -n 's/^oid sha256://p' "$file")" "$file" >>"$temporary/checksums"
  done < <(pointers)
  curl --config "$temporary/downloads" --create-dirs --fail --fail-early --silent --show-error --location \
    --connect-timeout 10 --retry 2 --parallel --parallel-max 16 \
    && (cd "$temporary/files" && shasum -a 256 --check --status ../checksums) \
    && cp -R "$temporary/files/." . \
    && cut -c 67- "$temporary/checksums" | git update-index -q --refresh --stdin
  rm -rf "$temporary"
}

pointer_count="$(pointers | awk 'END { print NR }')"
(( pointer_count > 0 )) || exit 0

if ! git lfs version >/dev/null 2>&1; then
  if [[ "$(uname -s)" == Linux && "$EUID" == 0 ]] && command -v apt-get >/dev/null 2>&1; then
    agent_log 'installing Git LFS'
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git-lfs
  else
    agent_fail 'Git LFS is required: install it from https://git-lfs.com and retry'
  fi
fi
# Husky owns the hooks, so only the filters are set up here.
git config filter.lfs.process >/dev/null || git lfs install --local --skip-repo

agent_log "resolving $pointer_count Git LFS pointers (using cached objects when available)"
if ! GIT_TERMINAL_PROMPT=0 git -c "lfs.url=https://github.com/$repository.git/info/lfs" \
  -c lfs.transfer.maxretries=2 lfs pull --include='*' --exclude=''; then
  agent_log 'the LFS API is unavailable; trying the media host'
  download_media
fi

[[ -z "$(pointers)" ]] || agent_fail 'some Git LFS files could not be downloaded'
