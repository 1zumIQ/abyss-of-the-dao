#!/usr/bin/env bash
set -euo pipefail

pr=${CANDIDATE_PR:?Missing pull request number}
base=${CANDIDATE_BASE:?Missing target revision}
head=${CANDIDATE_HEAD:?Missing pull request revision}
expected=${CANDIDATE_EXPECTED:-}

if ! [[ "$pr" =~ ^[1-9][0-9]*$ && "$base" =~ ^[0-9a-f]{40}$ && "$head" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'Invalid PR candidate inputs.' >&2
  exit 1
fi
if [[ "$(git rev-parse HEAD)" != "$base" || "$(git rev-parse refs/remotes/origin/dev-cf)" != "$base" ]]; then
  echo 'The candidate base is no longer the checked-out dev-cf tip.' >&2
  exit 1
fi
git cat-file -e "$head^{commit}"
if git merge-base --is-ancestor "$head" "$base"; then
  echo 'The pull request head is already included in the checked-out base.' >&2
  exit 1
fi

# Never use a conflict tree. merge-tree exits nonzero on conflicts and emits details.
if ! tree=$(git merge-tree --write-tree "$base" "$head"); then
  printf 'PR candidate cannot be merged:\n%s\n' "$tree" >&2
  exit 1
fi
[[ "$tree" =~ ^[0-9a-f]{40}$ ]]
# Parent timestamps make separate runners recreate exactly the same Git object.
base_time=$(git show -s --format=%ct "$base")
head_time=$(git show -s --format=%ct "$head")
timestamp=$((base_time > head_time ? base_time : head_time))
export GIT_AUTHOR_NAME='DaoYuan CI' GIT_COMMITTER_NAME='DaoYuan CI'
export GIT_AUTHOR_EMAIL='ci@users.noreply.github.com' GIT_COMMITTER_EMAIL='ci@users.noreply.github.com'
export GIT_AUTHOR_DATE="@$timestamp +0000" GIT_COMMITTER_DATE="@$timestamp +0000"
revision=$(git -c commit.gpgSign=false commit-tree "$tree" -p "$base" -p "$head" -m "Check PR #$pr")
if [[ -n "$expected" && "$revision" != "$expected" ]]; then
  echo "Candidate mismatch: expected $expected, built $revision." >&2
  exit 1
fi
git switch --detach "$revision"
printf 'Current PR candidate: pr=%s base=%s head=%s revision=%s tree=%s\n' "$pr" "$base" "$head" "$revision" "$tree"
printf 'revision=%s\n' "$revision" >> "$GITHUB_OUTPUT"
