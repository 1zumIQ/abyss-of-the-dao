#!/usr/bin/env bash

set -Eeuo pipefail

readonly daoyuan_vercel_scope="mayuworld"
readonly daoyuan_rust_toolchain="1.92.0"
readonly daoyuan_rust_target="wasm32-unknown-unknown"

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

# .worktreeinclude normally supplies these ignored files. The fallback keeps
# the setup usable when a source checkout lacks one of them.
daoyuan_ensure_vercel_app \
  apps/wiki \
  abyss-of-the-dao \
  KV_REST_API_URL
daoyuan_ensure_vercel_app \
  apps/workshop \
  abyss-of-the-dao-workshop \
  STORAGE_PREVIEW_DATABASE_URL
daoyuan_ensure_vercel_app \
  apps/scripts \
  abyss-of-the-dao-scripts \
  NEXT_PUBLIC_SCRIPT_ASSET_ORIGIN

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
