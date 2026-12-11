#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

cloud=false
ci=false
case "${1:-}" in
  '') ;;
  --cloud) cloud=true ;;
  --ci) ci=true ;;
  *) agent_fail "unknown bootstrap option: $1" ;;
esac

if [[ "$cloud" == 'true' ]]; then
  export CI=true
  export HUSKY=0
  export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
  bash "$AGENT_ENV_ROOT/tooling/agent-environment/system.sh"
fi

install_arguments=(--frozen-lockfile --config.confirmModulesPurge=false --prefer-offline)
if [[ "$ci" == 'true' ]]; then
  install_arguments+=(--no-runtime)
fi

agent_log "installing workspace dependencies with pnpm $(agent_pnpm --version)"
agent_pnpm install "${install_arguments[@]}"

if [[ "$ci" != 'true' && "$cloud" != 'true' && "${HUSKY:-}" != '0' ]]; then
  agent_log 'initializing Husky worktree shims'
  agent_pnpm run prepare
  [[ -f .husky/_/pre-commit ]] || agent_fail 'Husky did not generate .husky/_/pre-commit'
fi

agent_pnpm verify:runtime

if [[ "$ci" != 'true' ]]; then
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

  browser_key="$(agent_stage_key browsers-v1 \
    "$AGENT_ENV_ROOT/tooling/agent-environment/bootstrap.sh" \
    "$AGENT_ENV_ROOT/pnpm-lock.yaml")"
  if [[ ! -f "$AGENT_ENV_STATE_DIR/browsers-$browser_key" ]]; then
    agent_log 'ensuring Playwright Chromium and WebKit'
    agent_pnpm exec playwright install chromium webkit
    agent_write_marker "browsers-$browser_key" "$browser_key"
  fi

  bash "$AGENT_ENV_ROOT/tooling/agent-environment/third-party.sh" --test-fixtures
fi

if [[ "$cloud" == 'true' ]] \
  && [[ "$(git -C "$AGENT_ENV_ROOT" rev-parse --is-shallow-repository 2>/dev/null)" == 'true' ]]; then
  # Cloud platforms may clone only recent history, but Wiki development and the
  # pre-push gate read the commit that last changed each dataset input.
  agent_log 'fetching the full history of the shallow checkout'
  git -C "$AGENT_ENV_ROOT" fetch --unshallow --quiet \
    || agent_log 'warning: could not fetch the full history; Wiki development and verify:local need it'
fi

if [[ "$cloud" == 'true' ]]; then
  # Development reads a missing file's values from the environment too; the
  # files keep a cloud checkout working like a workstation's on any platform.
  agent_log 'writing missing local env files from the environment'
  (cd "$AGENT_ENV_ROOT" && agent_pnpm exec tsx tooling/dev/write-local-environment.ts)
fi

agent_log 'bootstrap complete'
