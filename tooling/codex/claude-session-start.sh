#!/usr/bin/env bash

# Claude Code SessionStart hook. Claude-managed worktrees only copy
# .worktreeinclude entries, so this runs setup-worktree.sh once per fresh
# linked worktree, the way the Codex environment setup script does. Its stdout
# reaches the session context, so setup output goes to a log in the worktree's
# Git dir and only a one-line summary is printed. It never fails the session.
#
# Desktop worktree sessions run project hooks in the main checkout, with
# CLAUDE_PROJECT_DIR pointing there; the session's worktree arrives only as
# the `cwd` field of the hook input JSON, so all Git queries run from it.

set -uo pipefail

daoyuan_session_cwd=""
# A direct terminal invocation uses the shell's current directory.
if [[ ! -t 0 ]]; then
  daoyuan_session_cwd="$(node -e '
    let input = "";
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      try { process.stdout.write(String(JSON.parse(input).cwd || "")); } catch {}
    });
  ' 2>/dev/null)"
fi
cd "${daoyuan_session_cwd:-$PWD}" 2>/dev/null || exit 0

daoyuan_repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
daoyuan_git_dir="$(cd "$(git rev-parse --git-dir)" && pwd -P)" || exit 0
daoyuan_common_dir="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)" || exit 0

# The primary checkout is maintained by hand.
[[ "$daoyuan_git_dir" != "$daoyuan_common_dir" ]] || exit 0

daoyuan_marker="$daoyuan_git_dir/daoyuan-worktree-setup-done"
daoyuan_lock="$daoyuan_git_dir/daoyuan-worktree-setup.lock"
daoyuan_setup_log="$daoyuan_git_dir/daoyuan-worktree-setup.log"

[[ -f "$daoyuan_marker" ]] && exit 0

daoyuan_claim_lock() {
  mkdir "$daoyuan_lock" 2>/dev/null || return 1
  printf '%s\n' "$$" >"$daoyuan_lock/pid"
}

# The lock is held while its owner is alive. An owner that was just created
# may not have written its PID yet.
daoyuan_lock_is_live() {
  local owner
  owner="$(cat "$daoyuan_lock/pid" 2>/dev/null)"
  if [[ -z "$owner" ]]; then
    [[ -n "$(find "$daoyuan_lock" -maxdepth 0 -mmin -1 2>/dev/null)" ]]
    return
  fi
  ps -p "$owner" -o command= 2>/dev/null | grep -q 'claude-session-start'
}

# A session that finds setup running elsewhere waits for it, so it never
# starts on a half-initialized worktree. The wait stays within the hook
# timeout in .claude/settings.json.
readonly daoyuan_wait_seconds=1080

daoyuan_wait_for_setup() {
  local waited=0
  while daoyuan_lock_is_live && ((waited < daoyuan_wait_seconds)); do
    sleep 2
    ((waited += 2))
  done
  if [[ -f "$daoyuan_marker" ]]; then
    printf 'Another session initialized this worktree (log: %s).\n' "$daoyuan_setup_log"
  elif daoyuan_lock_is_live; then
    printf 'Worktree setup is still running in another session after %ss; dependencies may be incomplete (log: %s).\n' "$waited" "$daoyuan_setup_log"
  else
    printf 'Worktree setup did not finish in another session; the next session start retries it (log: %s).\n' "$daoyuan_setup_log"
  fi
  exit 0
}

# Only one session at a time may reclaim a stale lock, and it re-checks the
# lock under that mutex, so it never deletes a lock another session has just
# claimed. A reclaimer killed mid-way leaves the mutex; an old one is cleared
# so a later session can retry.
daoyuan_reclaim_lock() {
  local mutex="$daoyuan_lock.reclaim"
  if ! mkdir "$mutex" 2>/dev/null; then
    [[ -n "$(find "$mutex" -maxdepth 0 -mmin +1 2>/dev/null)" ]] && rmdir "$mutex" 2>/dev/null
    return 1
  fi
  local status=1
  if ! daoyuan_lock_is_live; then
    rm -rf "$daoyuan_lock"
    daoyuan_claim_lock && status=0
  fi
  rmdir "$mutex"
  return "$status"
}

# Sessions started side by side in one worktree must not install concurrently.
# A session killed before its EXIT trap leaves the lock behind, so a lock
# whose owner is gone is reclaimed rather than blocking setup forever.
if ! daoyuan_claim_lock; then
  daoyuan_reclaim_lock || daoyuan_wait_for_setup
fi
trap 'rm -rf "$daoyuan_lock"' EXIT

if bash "$daoyuan_repo_root/tooling/codex/setup-worktree.sh" >"$daoyuan_setup_log" 2>&1; then
  touch "$daoyuan_marker"
  printf 'Initialized this worktree with tooling/codex/setup-worktree.sh (log: %s).\n' "$daoyuan_setup_log"
else
  # No marker, so the next session start retries.
  printf 'Worktree setup failed; dependencies or Husky shims may be missing. See %s.\n' "$daoyuan_setup_log"
fi
exit 0
