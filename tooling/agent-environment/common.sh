#!/usr/bin/env bash

AGENT_ENV_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$AGENT_ENV_ROOT" || exit 1
if [[ -d "$HOME/.cargo/bin" ]]; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi

agent_log() {
  printf '[agent-env] %s\n' "$*"
}

agent_fail() {
  printf '[agent-env] error: %s\n' "$*" >&2
  exit 1
}

agent_require_command() {
  command -v "$1" >/dev/null 2>&1 || agent_fail "required command is unavailable: $1"
}

agent_install_rustup() {
  if command -v rustup >/dev/null 2>&1; then
    return 0
  fi
  agent_require_command curl
  agent_log 'installing rustup'
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
    | sh -s -- -y --profile minimal --no-modify-path
  export PATH="$HOME/.cargo/bin:$PATH"
}

if command -v corepack >/dev/null 2>&1; then
  AGENT_ENV_PNPM=(corepack pnpm)
elif command -v pnpm >/dev/null 2>&1; then
  AGENT_ENV_PNPM=(pnpm)
else
  agent_fail 'pnpm or Corepack is required'
fi

agent_pnpm() {
  COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "${AGENT_ENV_PNPM[@]}" "$@"
}

agent_require_command git
agent_require_command node

AGENT_ENV_GIT_DIR="$(cd "$(git rev-parse --git-dir)" && pwd -P)" || agent_fail 'run inside a Daoyuan Git worktree'
AGENT_ENV_STATE_DIR="$AGENT_ENV_GIT_DIR/daoyuan-agent-environment"
mkdir -p "$AGENT_ENV_STATE_DIR"

agent_stage_key() {
  local stage="$1"
  shift
  {
    printf '%s\n' "$stage" "$(uname -s)-$(uname -m)"
    git hash-object -- "$@"
  } | git hash-object --stdin
}

agent_write_marker() {
  local name="$1"
  local key="$2"
  local directory="${3:-$AGENT_ENV_STATE_DIR}"
  local temporary="$directory/$name.tmp.$$"
  printf '%s\n' "$key" >"$temporary"
  mv "$temporary" "$directory/$name"
}

# Store the key with the installed tree so a restored snapshot can validate
# itself even when its Git directory has been replaced.
agent_core_key() (
  shopt -s nullglob
  agent_stage_key core-v1 pnpm-lock.yaml pnpm-workspace.yaml package.json \
    e2e/package.json apps/*/package.json packages/*/package.json tooling/*/package.json \
    patches/*.patch tooling/agent-environment/{common,bootstrap}.sh
)

agent_core_current() {
  [[ -x node_modules/.bin/tsx && -x node_modules/.bin/node \
    && -f node_modules/.modules.yaml && -f node_modules/.daoyuan-core \
    && ! node_modules/.modules.yaml -nt node_modules/.daoyuan-core \
    && "$(<node_modules/.daoyuan-core)" == "$1" ]]
}

agent_playwright_version() {
  node -e '
    const fs = require("node:fs");
    const lock = fs.readFileSync("pnpm-lock.yaml", "utf8");
    const match = lock.match(/^    \x27@playwright\/test\x27:\r?\n      specifier:[^\r?\n]+\r?\n      version: ([^\r?\n]+)\r?$/m);
    const version = match?.[1]?.trim().replace(/^[\x27\"]|[\x27\"]$/g, "");
    if (!version || !/^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(version)) {
      throw new Error("Cannot resolve the locked Playwright version");
    }
    process.stdout.write(version);
  '
}
