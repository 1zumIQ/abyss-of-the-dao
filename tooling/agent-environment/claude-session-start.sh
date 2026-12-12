#!/usr/bin/env bash

set -Eeuo pipefail

# SessionStart and SubagentStart both pass the folder to prepare as `cwd`. For
# an Agent-tool subagent with worktree isolation it is the subagent's own
# worktree; for any other subagent it is the parent's folder.
session_cwd=''
hook_event=''
if [[ ! -t 0 ]]; then
  # shellcheck disable=SC2016
  {
    IFS= read -r session_cwd || true
    IFS= read -r hook_event || true
  } < <(node -e '
    let input = "";
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      let hook = {};
      try { hook = JSON.parse(input); } catch {}
      process.stdout.write(`${hook.cwd || ""}\n${hook.hook_event_name || ""}\n`);
    });
  ')
fi
cd "${session_cwd:-$PWD}"

repo_root="$(git rev-parse --show-toplevel)"
git_dir="$(cd "$(git rev-parse --git-dir)" && pwd -P)"
common_dir="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)"
cloud=false
if [[ "${CLAUDE_CODE_REMOTE:-}" == 'true' ]]; then
  cloud=true
elif [[ "$git_dir" == "$common_dir" ]]; then
  exit 0
fi

state="$git_dir/daoyuan-agent-environment"
lock="$state/session-start.lock"
success="$state/session-start.success"
log="$state/session-start.log"

# SessionStart runs bootstrap to refresh missing environment files. Its cloud
# mode checks the same key below before installing dependencies.
if [[ "$hook_event" == 'SubagentStart' && -f "$success" ]]; then
  if [[ "$cloud" != true ]]; then
    exit 0
  fi
  # A shared worktree may have changed branches since the parent started.
  # shellcheck source=tooling/agent-environment/common.sh
  source "$repo_root/tooling/agent-environment/common.sh"
  if agent_core_current "$(agent_core_key)"; then
    exit 0
  fi
fi
invocation="$state/session-start.$$.invocation"
mkdir -p "$state"
: >"$invocation"
trap 'rm -f "$invocation"' EXIT

lock_is_live() {
  local owner
  owner="$(cat "$lock/pid" 2>/dev/null || true)"
  if [[ -z "$owner" ]]; then
    [[ -n "$(find "$lock" -maxdepth 0 -mmin -1 2>/dev/null)" ]]
    return
  fi
  ps -p "$owner" -o command= 2>/dev/null | grep -q 'claude-session-start'
}

claim_lock() {
  mkdir "$lock" 2>/dev/null || return 1
  printf '%s\n' "$$" >"$lock/pid"
}

reclaim_lock() {
  local mutex="$lock.reclaim"
  if ! mkdir "$mutex" 2>/dev/null; then
    [[ -n "$(find "$mutex" -maxdepth 0 -mmin +1 2>/dev/null)" ]] && rmdir "$mutex" 2>/dev/null
    return 1
  fi
  local status=1
  if ! lock_is_live; then
    rm -rf "$lock"
    claim_lock && status=0
  fi
  rmdir "$mutex"
  return "$status"
}

wait_for_setup() {
  local waited=0
  while lock_is_live && ((waited < 165)); do
    sleep 2
    ((waited += 2))
  done
  if [[ "$success" -nt "$invocation" ]]; then
    printf 'DaoYuan bootstrap completed in another session (log: %s).\n' "$log"
    exit 0
  fi
  if lock_is_live; then
    printf 'DaoYuan bootstrap is still running in another session; inspect %s.\n' "$log" >&2
  else
    printf 'DaoYuan bootstrap did not complete in another session; inspect %s and rerun pnpm bootstrap%s.\n' \
      "$log" "$([[ "$cloud" == 'true' ]] && printf ':cloud')" >&2
  fi
  exit 1
}

if ! claim_lock; then
  reclaim_lock || wait_for_setup
fi
trap 'rm -rf "$lock"; rm -f "$invocation"' EXIT

if [[ "$cloud" == 'true' ]]; then
  set -- --cloud
else
  set --
fi

if bash "$repo_root/tooling/agent-environment/bootstrap.sh" "$@" >"$log" 2>&1; then
  touch "$success"
  printf 'DaoYuan bootstrap completed (log: %s).\n' "$log"
else
  status=$?
  printf 'DaoYuan bootstrap failed with exit %s; inspect %s or rerun pnpm bootstrap%s.\n' \
    "$status" "$log" "$([[ "$cloud" == 'true' ]] && printf ':cloud')" >&2
  exit "$status"
fi
