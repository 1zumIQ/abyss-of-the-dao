#!/usr/bin/env bash

set -Eeuo pipefail

readonly daoyuan_vercel_scope="mayuworld"
readonly daoyuan_rust_toolchain="1.92.0"
readonly daoyuan_rust_target="wasm32-unknown-unknown"

# Third-party runtimes cloned under third-party/ by this script. Each entry is
# "<relative-dir> <clone-url> <branch>". Only upstream-available branches can
# be cloned: the primary checkout may sit on local-only branches (Daoyuan
# v2-ts, TauriTavern docs-refresh) that never exist on the remote, so the
# entries below pin the closest upstream line instead (Daoyuan v2, TauriTavern
# main). third-party/ is gitignored, so a fresh worktree has nothing to copy
# from git. See docs/development/third-party.md for purposes and maintenance.
readonly -a daoyuan_third_party=(
  'Daoyuan git@github-new:YttriumCarbide/Daoyuan.git v2'
  'JS-Slash-Runner https://github.com/N0VI028/JS-Slash-Runner.git main'
  'SillyTavern https://github.com/SillyTavern/SillyTavern.git release'
  'ST-Prompt-Template https://github.com/zonde306/ST-Prompt-Template.git main'
  'TauriTavern https://github.com/Darkatse/TauriTavern.git main'
)

# The private Agent SDKs, cloned with the GitHub CLI's credentials. Only publishing
# one needs its checkout, so a machine without access warns instead of failing setup.
readonly -a daoyuan_agent_sdks=(
  'daoyuan-review-sdk https://github.com/kyriwebblight/daoyuan-review-sdk.git main'
  'daoyuan-wiki-sdk https://github.com/kyriwebblight/daoyuan-wiki-sdk.git main'
)

daoyuan_log() {
  printf '[codex-setup] %s\n' "$*"
}

daoyuan_fail() {
  printf '[codex-setup] error: %s\n' "$*" >&2
  exit 1
}

daoyuan_require_command() {
  command -v "$1" >/dev/null 2>&1 || daoyuan_fail "required command is unavailable: $1"
}

daoyuan_repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" ||
  daoyuan_fail 'run this script from a Daoyuan Git worktree'
readonly daoyuan_repo_root

cd "$daoyuan_repo_root"

daoyuan_require_command node

if command -v corepack >/dev/null 2>&1; then
  daoyuan_pnpm=(corepack pnpm)
elif command -v pnpm >/dev/null 2>&1; then
  daoyuan_pnpm=(pnpm)
else
  daoyuan_fail 'pnpm or Corepack is required'
fi
readonly -a daoyuan_pnpm

daoyuan_log "using pnpm $("${daoyuan_pnpm[@]}" --version)"
daoyuan_log 'installing workspace dependencies'
"${daoyuan_pnpm[@]}" install \
  --frozen-lockfile \
  --config.confirmModulesPurge=false

# A linked worktree owns its generated .husky/_ shims even though Git config is
# shared with the primary checkout. Run prepare explicitly instead of assuming
# the install lifecycle regenerated them.
daoyuan_log 'initializing Husky worktree shims'
"${daoyuan_pnpm[@]}" run prepare
[[ -f .husky/_/pre-commit ]] ||
  daoyuan_fail 'Husky did not generate .husky/_/pre-commit'

# Path to the primary checkout: the common Git dir is <primary>/.git whether
# this script runs in the primary checkout or in a linked worktree.
daoyuan_primary_checkout() {
  local common_dir
  common_dir="$(git rev-parse --git-common-dir)" || return 1
  ( cd "$common_dir/.." && pwd -P )
}

# .worktreeinclude normally supplies the gitignored runtime files (Vercel
# links, local env, Cloudflare env files) before this script runs. The fallback
# uses this worktree's include list to restore missing files from the primary checkout;
# Cloudflare env files cannot be pulled from Vercel, so this copy is the only
# way a fresh worktree gets them.
daoyuan_copy_worktree_runtime_files() {
  local primary
  primary="$(daoyuan_primary_checkout)" || return 0
  [[ -n "${primary:-}" && -d "$primary" && "$primary" != "$daoyuan_repo_root" ]] || return 0

  local include_file="$daoyuan_repo_root/.worktreeinclude"
  [[ -f "$include_file" ]] || return 0

  local relative
  while IFS= read -r relative || [[ -n "$relative" ]]; do
    relative="${relative%%#*}"
    relative="$(printf '%s' "$relative" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
    [[ -n "$relative" ]] || continue
    [[ -e "$daoyuan_repo_root/$relative" ]] && continue
    [[ -f "$primary/$relative" ]] || continue
    daoyuan_log "copying $relative from primary checkout"
    mkdir -p "$(dirname "$daoyuan_repo_root/$relative")"
    cp -p "$primary/$relative" "$daoyuan_repo_root/$relative"
  done < "$include_file"
}

daoyuan_log 'restoring runtime files missing from the worktree'
daoyuan_copy_worktree_runtime_files

daoyuan_ensure_vercel_app() {
  local app_path="$1"
  local project_name="$2"
  local required_key="$3"

  if [[ ! -f "$app_path/.vercel/project.json" ]]; then
    daoyuan_log "linking $app_path to Vercel project $project_name"
    (
      cd "$app_path"
      "${daoyuan_pnpm[@]}" exec vercel link \
        --yes \
        --scope "$daoyuan_vercel_scope" \
        --project "$project_name"
    )
  else
    daoyuan_log "reusing $app_path/.vercel/project.json"
  fi

  if [[ ! -s "$app_path/.env.local" ]] ||
    ! grep -q "^${required_key}=" "$app_path/.env.local"; then
    daoyuan_log "pulling $app_path Development environment"
    (
      cd "$app_path"
      "${daoyuan_pnpm[@]}" exec vercel env pull \
        .env.local \
        --environment=development \
        --yes
    )
  else
    daoyuan_log "reusing $app_path/.env.local"
  fi
}

# The runtime copy above normally supplies these ignored files; the Vercel link
# and pull stay as fallbacks for when the primary checkout lacks one of them.
daoyuan_ensure_vercel_app \
  apps/wiki \
  abyss-of-the-dao \
  KV_REST_API_URL
daoyuan_ensure_vercel_app \
  apps/scripts \
  abyss-of-the-dao-scripts \
  NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN
daoyuan_ensure_vercel_app \
  apps/check-ip \
  check-ip \
  VERCEL_OIDC_TOKEN

daoyuan_is_git_checkout() {
  # Git resolves both clone metadata directories and linked worktree gitfiles.
  git -C "$1" rev-parse --resolve-git-dir .git >/dev/null 2>&1
}

# third-party/ is gitignored. Clone only entries that are missing locally.
daoyuan_ensure_third_party() {
  local entry dir url branch
  for entry in "${daoyuan_third_party[@]}"; do
    read -r dir url branch <<< "$entry"
    if daoyuan_is_git_checkout "$daoyuan_repo_root/third-party/$dir"; then
      daoyuan_log "reusing third-party/$dir"
    elif [[ -e "$daoyuan_repo_root/third-party/$dir" ]]; then
      daoyuan_fail "third-party/$dir exists but is not a Git checkout; remove it and rerun"
    else
      # third-party/ is gitignored, so a fresh worktree has no directory for
      # git clone to create its checkout in.
      mkdir -p "$daoyuan_repo_root/third-party"
      daoyuan_log "cloning third-party/$dir ($branch)"
      git clone --single-branch --branch "$branch" \
        "$url" "$daoyuan_repo_root/third-party/$dir"
    fi
  done
}

daoyuan_ensure_agent_sdks() {
  local entry dir url branch
  for entry in "${daoyuan_agent_sdks[@]}"; do
    read -r dir url branch <<< "$entry"
    if daoyuan_is_git_checkout "$daoyuan_repo_root/third-party/$dir"; then
      daoyuan_log "reusing third-party/$dir"
    elif [[ -e "$daoyuan_repo_root/third-party/$dir" ]]; then
      daoyuan_fail "third-party/$dir exists but is not a Git checkout; remove it and rerun"
    elif git -c credential.helper= -c 'credential.helper=!gh auth git-credential' clone --single-branch --branch "$branch" \
      "$url" "$daoyuan_repo_root/third-party/$dir"; then
      daoyuan_log "cloned third-party/$dir ($branch)"
    else
      daoyuan_log "skipping third-party/$dir: no access to $url"
    fi
  done
}

daoyuan_log 'ensuring third-party local runtimes'
daoyuan_ensure_third_party
daoyuan_ensure_agent_sdks

daoyuan_require_command rustup
daoyuan_log "ensuring Rust $daoyuan_rust_toolchain and Workshop WASM tooling"
rustup toolchain install "$daoyuan_rust_toolchain" \
  --profile minimal \
  --component clippy,rustfmt \
  --target "$daoyuan_rust_target" \
  --no-self-update

daoyuan_log 'ensuring Playwright Chromium is installed'
"${daoyuan_pnpm[@]}" exec playwright install chromium

daoyuan_log 'worktree initialization complete'
