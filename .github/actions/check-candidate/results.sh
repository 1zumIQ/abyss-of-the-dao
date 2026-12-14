#!/usr/bin/env bash
# Find the newest signed results of this PR that a current-base candidate
# can reuse: one from an ordinary PR run and one from an earlier candidate.
#
# A candidate runs on dev-cf, so it can read neither the PR's Actions cache
# nor its Turbo namespace. Both kinds of run also upload their results as an
# artifact named after the immutable key the tags were computed with,
# `pr-checks-v2-<os>-<arch>-<pr>-<run>-<attempt>`, after every required job
# passed. This script only names candidates for download. The planner
# recomputes each tag from the current graph, the PR's merge ref, the
# toolchain and the producer's key, so a foreign, stale or altered file
# matches nothing.
#
# Runs before the candidate merge replaces this checkout with PR files. Any
# failure reuses nothing and never fails the job.
set -uo pipefail

pr=${CANDIDATE_PR:-}
repo=${GITHUB_REPOSITORY:-}
if ! [[ $pr =~ ^[1-9][0-9]*$ && -n $repo && -n ${RUNNER_OS:-} && -n ${RUNNER_ARCH:-} ]]; then
  echo 'Earlier PR results: invalid inputs; none reused.'
  exit 0
fi
prefix="pr-checks-v2-$RUNNER_OS-$RUNNER_ARCH-$pr-"
self=${GITHUB_RUN_ID:-0}

report() {
  echo "Earlier PR results: $1"
}

if ! pull=$(gh api "repos/$repo/pulls/$pr" 2> /dev/null) || ! branch=$(jq -er --arg repo "$repo" '
  select(.state == "open" and .head.repo.full_name == $repo and .base.repo.full_name == $repo
    and .base.ref == "dev-cf") | .head.ref' <<< "$pull" 2> /dev/null); then
  report "PR #$pr is unavailable or not an open same-repository PR into dev-cf; none reused."
  exit 0
fi

# The artifact of a run's newest attempt that uploaded one, if unexpired.
artifact() {
  local run=$1
  gh api "repos/$repo/actions/runs/$run/artifacts?per_page=100" 2> /dev/null | jq -r --arg prefix "$prefix$run-" '
    [.artifacts[]? | select(.expired == false and (.name | startswith($prefix))
      and (.name | ltrimstr($prefix) | test("^[1-9][0-9]{0,3}$")))]
    | sort_by(.name | ltrimstr($prefix) | tonumber) | last | .name // empty' 2> /dev/null
}

# Scans the five newest successful runs a query returns that pass a filter.
find_results() {
  local label=$1 filter=$2 runs run name
  shift 2
  if ! runs=$(gh api -X GET "$@" 2> /dev/null | jq -r --arg repo "$repo" --arg branch "$branch" \
    --argjson pr "$pr" --arg self "$self" "
    [.workflow_runs[]? | select(.conclusion == \"success\" and .head_repository.full_name == \$repo
      and (.id | tostring) != \$self) | select($filter)] | .[:5][] | .id" 2> /dev/null); then
    report "$label lookup failed; none reused from it."
    return 0
  fi
  for run in $runs; do
    name=$(artifact "$run")
    if [[ -n $name ]]; then
      printf '%s-run=%s\n%s-name=%s\n' "$label" "$run" "$label" "$name" >> "${GITHUB_OUTPUT:-/dev/null}"
      report "$label run $run, $name."
      return 0
    fi
  done
  report "no successful $label run of PR #$pr has results."
}

# GitHub lists only open PRs for a run, and none once the PR is closed.
# shellcheck disable=SC2016 # jq variables
find_results pr '.event == "pull_request" and .path == ".github/workflows/check.yml"
    and .head_branch == $branch and ((.pull_requests // []) | all(.number == $pr))' \
  "repos/$repo/actions/workflows/check.yml/runs" -f event=pull_request -f status=success \
  -f "branch=$branch" -f per_page=20
# Every successful candidate passed the same PR head check before running
# PR code, so its title names the PR whose code it ran.
# shellcheck disable=SC2016 # jq variables
find_results candidate '.event == "workflow_dispatch" and .head_branch == "dev-cf"
    and .path == ".github/workflows/check-pr-candidate.yml"
    and .display_title == "Check PR #\($pr) on current dev-cf"' \
  "repos/$repo/actions/workflows/check-pr-candidate.yml/runs" -f event=workflow_dispatch -f status=success \
  -f branch=dev-cf -f per_page=30
exit 0
