#!/usr/bin/env bash
# Name the newest results the trusted promoter admitted from merged PRs.
#
# The Promote PR checks workflow runs on each dev-cf push and uploads its
# records as the `check-promoted-v1` artifact. Any job can upload an
# artifact with that name, so only one from a successful push run of that
# workflow on dev-cf counts. Prints `run=<id>` for actions/download-artifact.
#
# PR runs and candidates read the records; the promoter reads its previous
# records here too. Any failure names nothing and never fails the job.
set -uo pipefail

repo=${GITHUB_REPOSITORY:-}
workflow='.github/workflows/check-promote.yml'

report() {
  echo "Promoted results: $1"
}

if [[ -z $repo ]]; then
  report 'invalid inputs; none used.'
  exit 0
fi
if ! artifacts=$(gh api -X GET "repos/$repo/actions/artifacts" -f name=check-promoted-v1 -f per_page=10 2> /dev/null); then
  report 'lookup failed; none used.'
  exit 0
fi
# The list is newest first. A promoter run still in progress has no conclusion yet.
for run in $(jq -r '.artifacts[]? | select(.expired == false and .workflow_run.head_branch == "dev-cf")
  | .workflow_run.id' <<< "$artifacts" 2> /dev/null | head -n 3); do
  [[ $run =~ ^[1-9][0-9]*$ ]] || continue
  if gh api "repos/$repo/actions/runs/$run" 2> /dev/null | jq -e --arg workflow "$workflow" --arg repo "$repo" '
    .path == $workflow and .event == "push" and .head_branch == "dev-cf" and .conclusion == "success"
      and .head_repository.full_name == $repo' > /dev/null 2>&1; then
    echo "run=$run" >> "${GITHUB_OUTPUT:-/dev/null}"
    report "run $run."
    exit 0
  fi
done
report 'no successful promoter run has records; none used.'
exit 0
