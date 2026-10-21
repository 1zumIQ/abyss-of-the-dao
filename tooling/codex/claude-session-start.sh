#!/usr/bin/env bash

# Claude Code SessionStart hook. Claude-managed worktrees only copy
# .worktreeinclude entries, so this runs setup-worktree.sh once per fresh
# linked worktree, the way the Codex environment setup script does. Its stdout
# reaches the session context, so setup output goes to a log in the worktree's
# Git dir and only a one-line summary is printed. It never fails the session.

set -uo pipefail

daoyuan_repo_root="$(git rev-parse --show-toplevel 2>/dev/null)" || exit 0
daoyuan_git_dir="$(cd "$(git rev-parse --git-dir)" && pwd -P)" || exit 0
daoyuan_common_dir="$(cd "$(git rev-parse --git-common-dir)" && pwd -P)" || exit 0

# The primary checkout is maintained by hand.
[[ "$daoyuan_git_dir" != "$daoyuan_common_dir" ]] || exit 0

daoyuan_marker="$daoyuan_git_dir/daoyuan-worktree-setup-done"
daoyuan_lock="$daoyuan_git_dir/daoyuan-worktree-setup.lock"
daoyuan_setup_log="$daoyuan_git_dir/daoyuan-worktree-setup.log"

[[ -f "$daoyuan_marker" ]] && exit 0

# Sessions started side by side in one worktree must not install concurrently.
if ! mkdir "$daoyuan_lock" 2>/dev/null; then
  printf 'Worktree setup is already running in another session (log: %s).\n' "$daoyuan_setup_log"
  exit 0
fi
trap 'rmdir "$daoyuan_lock" 2>/dev/null' EXIT

if bash "$daoyuan_repo_root/tooling/codex/setup-worktree.sh" >"$daoyuan_setup_log" 2>&1; then
  touch "$daoyuan_marker"
  printf 'Initialized this worktree with tooling/codex/setup-worktree.sh (log: %s).\n' "$daoyuan_setup_log"
else
  # No marker, so the next session start retries.
  printf 'Worktree setup failed; dependencies or Husky shims may be missing. See %s.\n' "$daoyuan_setup_log"
fi
exit 0
