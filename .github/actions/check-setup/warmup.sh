#!/usr/bin/env bash
# Report the newest daily Full warmup and let one dev-cf push stand in for
# an overdue one.
#
# Check warms shared Full results on dev-cf at 08:17 UTC. GitHub can delay
# or drop a scheduled run: the December 13, 2026 slot started 15.5 hours
# late. A warmup is a successful scheduled Check on dev-cf, or a dev-cf push
# that this script upgraded to Full; that push's final job uploads the
# `check-full-warmup` marker. When the newest warmup started more than
# DAOYUAN_WARMUP_GRACE_HOURS ago (default 26: one day plus two hours) and no
# scheduled Check is queued or running, a dev-cf push prints `full=true`.
# Pushes cancel each other, so at most one recovery runs at a time, and the
# next push sees its marker.
#
# Every run reports the age in its summary. A failed lookup reports that the
# age is unknown and never upgrades a push or fails the job.
set -uo pipefail

repo=${GITHUB_REPOSITORY:-}
grace=${DAOYUAN_WARMUP_GRACE_HOURS:-26}
now=${DAOYUAN_WARMUP_NOW:-$(date -u +%s)}
workflow='.github/workflows/check.yml'

summary() {
  echo "$1"
  if [[ -n ${GITHUB_STEP_SUMMARY:-} ]]; then printf '%s\n\n' "$1" >> "$GITHUB_STEP_SUMMARY"; fi
}

if [[ -z $repo || ! $grace =~ ^[1-9][0-9]*$ ]]; then
  summary 'Daily Full warmup: unknown (invalid configuration).'
  exit 0
fi

# Prints `id sha started-epoch` for a successful trusted run on dev-cf.
# shellcheck disable=SC2016 # jq variables
trusted='select(.path == $workflow and .head_branch == "dev-cf" and .conclusion == "success")
  | "\(.id) \(.head_sha) \(.run_started_at | fromdateiso8601)"'

if ! scheduled=$(gh api -X GET "repos/$repo/actions/workflows/check.yml/runs" -f event=schedule \
  -f branch=dev-cf -f per_page=10 2> /dev/null) \
  || ! markers=$(gh api -X GET "repos/$repo/actions/artifacts" -f name=check-full-warmup -f per_page=10 2> /dev/null); then
  summary 'Daily Full warmup: unknown (GitHub API lookup failed).'
  exit 0
fi
pending=$(jq -r '[.workflow_runs[]? | select(.status != "completed")] | length' <<< "$scheduled" 2> /dev/null || echo 0)
newest=$(jq -r --arg workflow "$workflow" "[.workflow_runs[]? | select(.event == \"schedule\") | $trusted] | first // empty" \
  <<< "$scheduled" 2> /dev/null)

# The artifact list is newest first. Confirm the run behind each marker,
# since any job can upload an artifact with this name.
for id in $(jq -r '.artifacts[]? | select(.expired == false and .workflow_run.head_branch == "dev-cf")
  | .workflow_run.id' <<< "$markers" 2> /dev/null | head -n 5); do
  [[ $id =~ ^[1-9][0-9]*$ ]] || continue
  marker=$(gh api "repos/$repo/actions/runs/$id" 2> /dev/null \
    | jq -r --arg workflow "$workflow" "select(.event == \"push\") | $trusted" 2> /dev/null)
  if [[ -n $marker ]]; then
    if [[ -z $newest || ${marker##* } -gt ${newest##* } ]]; then newest=$marker; fi
    break
  fi
done

overdue=false
if [[ -n $newest ]]; then
  read -r run sha started <<< "$newest"
  age=$((now - started))
  hours=$(awk -v seconds="$age" 'BEGIN { printf "%.1f", seconds / 3600 }')
  line="Daily Full warmup: run $run on \`${sha:0:9}\`, started $hours h ago."
  ((age > grace * 3600)) && overdue=true
else
  line='Daily Full warmup: none succeeded in the last week.'
  overdue=true
fi
if [[ $overdue == true ]]; then
  echo "::warning::The daily Full warmup is overdue (more than $grace h)."
  line+=" Overdue after $grace h."
fi
if [[ $overdue == true && $pending != 0 ]]; then
  line+=' A scheduled Check is queued or running.'
elif [[ $overdue == true && ${GITHUB_EVENT_NAME:-} == push && ${GITHUB_REF:-} == refs/heads/dev-cf ]]; then
  echo 'full=true' >> "${GITHUB_OUTPUT:-/dev/null}"
  line+=' This push runs Full in its place.'
fi
summary "$line"
exit 0
