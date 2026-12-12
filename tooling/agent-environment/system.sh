#!/usr/bin/env bash

set -Eeuo pipefail

# shellcheck source=tooling/agent-environment/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

prefetch=false
minimal=false
for option in "$@"; do
  case "$option" in
    --prefetch) prefetch=true ;;
    --minimal) minimal=true ;;
    *) agent_fail "unknown system setup option: $option" ;;
  esac
done

prefetch_key="$(agent_stage_key prefetch-v1 \
  "$AGENT_ENV_ROOT/tooling/agent-environment/system.sh" \
  "$AGENT_ENV_ROOT/pnpm-lock.yaml")"
prefetch_marker="$AGENT_ENV_STATE_DIR/prefetch-$prefetch_key"

export CI=true
export DEBIAN_FRONTEND=noninteractive
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

if [[ "$minimal" == true ]]; then
  [[ "$prefetch" == true ]] || agent_fail '--minimal requires --prefetch'
  if [[ ! -f "$prefetch_marker" ]]; then
    agent_log 'prewarming locked Node.js and workspace dependencies'
    agent_pnpm fetch
    agent_write_marker "prefetch-$prefetch_key" "$prefetch_key"
  fi
  exit 0
fi

[[ "$(uname -s)" == Linux ]] || agent_fail 'full cloud system setup supports Linux only'
[[ "$EUID" == 0 ]] || agent_fail 'full cloud system setup must run as root'
agent_require_command apt-get

system_key="$(agent_stage_key system-v1 \
  "$AGENT_ENV_ROOT/tooling/agent-environment/common.sh" \
  "$AGENT_ENV_ROOT/tooling/agent-environment/system.sh" \
  "$AGENT_ENV_ROOT/pnpm-lock.yaml" \
  "$AGENT_ENV_ROOT/packages/previewer/solver/rust-toolchain.toml")"
system_marker="$AGENT_ENV_STATE_DIR/system-$system_key"
rust_pid=''
prefetch_pid=''
browser_dependencies_pid=''
rust_log="$AGENT_ENV_STATE_DIR/rust-$system_key.log"
prefetch_log="$AGENT_ENV_STATE_DIR/prefetch-$prefetch_key.log"
browser_dependencies_log="$AGENT_ENV_STATE_DIR/browser-dependencies-$system_key.log"

if [[ ! -f "$system_marker" ]]; then
  (
    agent_install_rustup
    agent_log 'installing the resolver Rust toolchain'
    cd "$AGENT_ENV_ROOT/packages/previewer/solver"
    rustup toolchain install
    if [[ -d "$HOME/.cargo/bin" ]]; then
      for tool in cargo rustup rustc rustdoc rustfmt cargo-clippy cargo-fmt clippy-driver; do
        if [[ -f "$HOME/.cargo/bin/$tool" ]]; then
          ln -sfn "$HOME/.cargo/bin/$tool" "/usr/local/bin/$tool"
        fi
      done
    fi
  ) >"$rust_log" 2>&1 &
  rust_pid=$!

  if [[ "$prefetch" == 'true' && ! -f "$prefetch_marker" ]]; then
    agent_pnpm fetch >"$prefetch_log" 2>&1 &
    prefetch_pid=$!
  fi

  playwright_version="$(agent_playwright_version)"
  agent_pnpm dlx "playwright@$playwright_version" install-deps chromium webkit \
    >"$browser_dependencies_log" 2>&1 &
  browser_dependencies_pid=$!

  status=0
  agent_log 'downloading locked Chromium and WebKit while system dependencies install'
  agent_pnpm dlx "playwright@$playwright_version" install chromium webkit || status=$?
  wait "$browser_dependencies_pid" || status=1
  if [[ -n "$rust_pid" ]]; then
    wait "$rust_pid" || status=1
  fi
  if [[ -n "$prefetch_pid" ]]; then
    wait "$prefetch_pid" || status=1
  fi
  if [[ "$status" != '0' ]]; then
    agent_fail "system setup failed; inspect $browser_dependencies_log, $rust_log and $prefetch_log"
  fi

  agent_write_marker "system-$system_key" "$system_key"
  if [[ -n "$prefetch_pid" ]]; then
    agent_write_marker "prefetch-$prefetch_key" "$prefetch_key"
  fi
else
  agent_log 'system dependencies are current'
fi

if [[ "$prefetch" == 'true' && ! -f "$prefetch_marker" ]]; then
  agent_log 'prewarming the pnpm store from pnpm-lock.yaml'
  agent_pnpm fetch
  agent_write_marker "prefetch-$prefetch_key" "$prefetch_key"
elif [[ "$prefetch" == 'true' ]]; then
  agent_log 'pnpm store prefetch is current'
fi
