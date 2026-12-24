#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cloud=false
ci=false
plan=false
rust=false
browsers=false
fixtures=false
if (( $# == 0 )); then
  # Preserve full setup for an ordinary local checkout.
  set -- --with-rust --with-browsers --with-fixtures
fi
for option in "$@"; do
  case "$option" in
    --cloud) cloud=true ;;
    --ci) ci=true ;;
    --ci-plan) ci=true; plan=true ;;
    --with-rust) rust=true ;;
    --with-browsers) browsers=true ;;
    --with-fixtures) fixtures=true ;;
    *) agent_fail "unknown bootstrap option: $option" ;;
  esac
done
if [[ "$ci" == true && "$cloud" == true ]]; then
  agent_fail 'choose either --ci or --cloud'
fi

if [[ "$cloud" == 'true' ]]; then
  export CI=true
  export HUSKY=0
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  core_key="$(agent_core_key)"
fi

install_arguments=(--frozen-lockfile --config.confirmModulesPurge=false --prefer-offline)
if [[ "$ci" == 'true' ]]; then
  install_arguments+=(--no-runtime)
fi

if [[ "$plan" == true ]]; then
  # The root owns Turbo and tsx. Frozen installs still validate every importer.
  install_arguments+=(--filter daoyuan-monorepo)
fi

if [[ "$cloud" == true ]] && agent_core_current "$core_key"; then
  agent_log 'the installed workspace matches the cloud snapshot'
else
  agent_log 'installing workspace dependencies'
  agent_pnpm install "${install_arguments[@]}"
fi

if [[ "$ci" != 'true' && "$cloud" != 'true' && "${HUSKY:-}" != '0' ]]; then
  agent_log 'initializing Husky worktree shims'
  agent_pnpm run prepare
  [[ -f .husky/_/pre-commit ]] || agent_fail 'Husky did not generate .husky/_/pre-commit'
fi

agent_pnpm verify:runtime

if ! bash "$AGENT_ENV_ROOT/tooling/agent-environment/lfs.sh"; then
  # A cloud network policy can block the download, and most tasks do without it.
  [[ "$cloud" == true ]] || agent_fail 'the Git LFS files are missing'
  agent_log 'warning: Git LFS files are missing; the Wiki build and its world map need them'
fi

if [[ "$rust" == true ]]; then
  agent_install_rustup
  rust_key="$(agent_stage_key rust-v1 \
    "$AGENT_ENV_ROOT/tooling/agent-environment/bootstrap.sh" \
    "$AGENT_ENV_ROOT/packages/previewer/solver/rust-toolchain.toml")"
  if [[ ! -f "$AGENT_ENV_STATE_DIR/rust-$rust_key" ]]; then
    agent_log 'ensuring the resolver Rust toolchain'
    (
      cd "$AGENT_ENV_ROOT/packages/previewer/solver"
      rustup toolchain install
    )
    agent_write_marker "rust-$rust_key" "$rust_key"
  fi
fi

if [[ "$browsers" == true ]]; then
  browser_key="$(agent_stage_key browsers-v1 \
    "$AGENT_ENV_ROOT/tooling/agent-environment/bootstrap.sh" \
    "$AGENT_ENV_ROOT/pnpm-lock.yaml")"
  if [[ ! -f "$AGENT_ENV_STATE_DIR/browsers-$browser_key" ]]; then
    agent_log 'ensuring Playwright Chromium and WebKit'
    if [[ "$(uname -s)" == Linux && "$EUID" == 0 ]]; then
      DEBIAN_FRONTEND=noninteractive agent_pnpm exec playwright install --with-deps chromium webkit
    else
      agent_pnpm exec playwright install chromium webkit
    fi
    agent_write_marker "browsers-$browser_key" "$browser_key"
  fi
fi

if [[ "$fixtures" == true ]]; then
  bash "$AGENT_ENV_ROOT/tooling/agent-environment/third-party.sh" --test-fixtures
fi

if [[ "$cloud" == 'true' ]] \
  && [[ "$(git -C "$AGENT_ENV_ROOT" rev-parse --is-shallow-repository 2>/dev/null)" == 'true' ]]; then
  # Wiki development and verification use the last commit of each dataset input.
  agent_log 'fetching the full history of the shallow checkout'
  git -C "$AGENT_ENV_ROOT" fetch --unshallow --quiet \
    || agent_log 'warning: could not fetch the full history; Wiki development and verify:local need it'
fi

if [[ "$cloud" == 'true' ]]; then
  # Development reads a missing file's values from the environment too; the
  # files keep a cloud checkout working like a workstation's on any platform.
  agent_log 'writing missing local env files from the environment'
  agent_pnpm exec tsx tooling/dev/write-local-environment.ts
  agent_write_marker .daoyuan-core "$core_key" node_modules
fi

agent_log 'bootstrap complete'
