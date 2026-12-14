#!/usr/bin/env bash
# Promote the Full results that a merged PR passed on exactly the merged
# tree, so that later PRs and candidates skip those output-free tasks.
#
# `select` runs on a dev-cf push. It requires exactly one PR into dev-cf
# merged as this commit, then looks for the `check-manifest-v1-<tree>`
# artifact named after this commit's tree. Only a successful Check of that
# PR counts: a pull_request run of its branch at its merged head, or a
# current-base candidate titled with the PR whose Check workflows match the
# merged commit's. Equal trees and workflows mean the run used the merged
# check.yml and planner, so its manifest is trusted as is.
# Prints `run`, `pr` and `tree`.
#
# `executed` runs in each Full job of a PR run or candidate, after Turbo.
# It writes RUNNER_TEMP/check-executed/executed.json with the tasks that
# Turbo's run summary shows ran there and passed: a cache miss with exit
# code 0. The planner lists a task it scheduled; only this evidence shows
# that the job ran it rather than restoring a result it could read.
#
# `admit` validates the downloaded manifest and keeps only its tasks that
# some Full job's evidence under PROMOTION_EXECUTED names with the same hash.
# It adds them to the previous records, dropping that PR's older entry and
# entries promoted more than DAOYUAN_PROMOTION_HOURS ago (default 168,
# Turbo's retention). Writes RUNNER_TEMP/check-promoted/promoted.json and
# prints `promoted=true`. When the previous records were named but not
# downloaded, it writes nothing, so the last good records stay the newest.
#
# Any failure promotes nothing and never fails the job: the task falls back
# to ordinary verification and the daily warmup.
set -uo pipefail
shopt -s nullglob

repo=${GITHUB_REPOSITORY:-}
revision=${GITHUB_SHA:-}

report() {
  echo "Promotion: $1"
}

select_results() {
  local tree pulls pr branch head artifacts run kind
  if ! [[ -n $repo && $revision =~ ^[0-9a-f]{40}$ ]] || ! tree=$(git rev-parse "$revision^{tree}" 2> /dev/null); then
    report 'invalid inputs; nothing promoted.'
    return 0
  fi
  if ! pulls=$(gh api "repos/$repo/commits/$revision/pulls" 2> /dev/null) || ! read -r pr branch head < <(jq -er \
    --arg repo "$repo" --arg sha "$revision" '
    [.[]? | select(.merged_at != null and .merge_commit_sha == $sha and .base.ref == "dev-cf"
      and .base.repo.full_name == $repo and .head.repo.full_name == $repo)]
    | select(length == 1) | .[0] | "\(.number) \(.head.ref) \(.head.sha)"' <<< "$pulls" 2> /dev/null); then
    report "no single PR into dev-cf was merged as ${revision:0:9}; nothing promoted."
    return 0
  fi
  if ! artifacts=$(gh api -X GET "repos/$repo/actions/artifacts" -f "name=check-manifest-v1-$tree" -f per_page=10 2> /dev/null); then
    report "lookup failed for PR #$pr; nothing promoted."
    return 0
  fi
  for run in $(jq -r '.artifacts[]? | select(.expired == false) | .workflow_run.id' <<< "$artifacts" 2> /dev/null | head -n 5); do
    [[ $run =~ ^[1-9][0-9]*$ ]] || continue
    # shellcheck disable=SC2016 # jq variables
    kind=$(gh api "repos/$repo/actions/runs/$run" 2> /dev/null | jq -r --arg repo "$repo" --argjson pr "$pr" \
      --arg branch "$branch" --arg head "$head" '
      select(.conclusion == "success" and .head_repository.full_name == $repo)
      | if .path == ".github/workflows/check.yml" and .event == "pull_request"
          and .head_branch == $branch and .head_sha == $head then "pr"
        elif .path == ".github/workflows/check-pr-candidate.yml" and .event == "workflow_dispatch"
          and .head_branch == "dev-cf" and .display_title == "Check PR #\($pr) on current dev-cf"
          and (.head_sha | test("^[0-9a-f]{40}$")) then "candidate \(.head_sha)"
        else empty end' 2> /dev/null)
    # A candidate runs the Check workflow of the dev-cf commit it was
    # dispatched on, not the merged one. Its steps match the merged tree's
    # only when neither workflow changed in between.
    if [[ $kind == candidate* ]] && ! gh api "repos/$repo/compare/${kind#candidate }...$revision" 2> /dev/null | jq -e '
      (.files | length) < 300 and all(.files[]; .filename != ".github/workflows/check.yml"
        and .filename != ".github/workflows/check-pr-candidate.yml"
        and .previous_filename != ".github/workflows/check.yml")' > /dev/null 2>&1; then
      report "candidate run $run used a different Check workflow; skipped."
      continue
    fi
    if [[ -n $kind ]]; then
      printf 'run=%s\npr=%s\ntree=%s\n' "$run" "$pr" "$tree" >> "${GITHUB_OUTPUT:-/dev/null}"
      report "PR #$pr, run $run tested tree ${tree:0:9}."
      return 0
    fi
  done
  report "no successful Check of PR #$pr tested tree ${tree:0:9}; nothing promoted."
}

executed() {
  local output=${RUNNER_TEMP:-/tmp}/check-executed summaries=(.turbo/runs/*.json)
  if ((${#summaries[@]} == 0)); then
    report 'no Turbo run summary; this job adds no execution evidence.'
    return 0
  fi
  if ! { mkdir -p "$output" && jq -cs '{ version: 1, tasks: ([.[].tasks[]?
    | select(.cache.status == "MISS" and .execution.exitCode == 0) | [.taskId, .hash]] | unique) }' \
    "${summaries[@]}" > "$output/executed.json" 2> /dev/null; }; then
    rm -f "$output/executed.json"
    report 'unreadable Turbo run summary; this job adds no execution evidence.'
    return 0
  fi
  report "$(jq '.tasks | length' "$output/executed.json") tasks ran in this job."
}

admit() {
  local manifest=${PROMOTION_MANIFEST:-} previous=${PROMOTION_PREVIOUS:-} hours=${DAOYUAN_PROMOTION_HOURS:-168}
  local now=${DAOYUAN_PROMOTION_NOW:-$(date -u +%s)} output=${RUNNER_TEMP:-/tmp}/check-promoted state ran evidence
  if ! [[ ${PROMOTION_PR:-} =~ ^[1-9][0-9]*$ && ${PROMOTION_RUN:-} =~ ^[1-9][0-9]*$ && ${PROMOTION_TREE:-} =~ ^[0-9a-f]{40}$
    && $revision =~ ^[0-9a-f]{40}$ && $hours =~ ^[1-9][0-9]*$ && -n $manifest && -n ${PROMOTION_EXECUTED:-} ]]; then
    report 'invalid inputs; nothing promoted.'
    return 0
  fi
  if [[ -n $previous && ! -s $previous ]]; then
    report 'previous records unavailable; nothing promoted.'
    return 0
  fi
  # One artifact per Full job; a single match may download without its folder.
  evidence=("$PROMOTION_EXECUTED"/*/executed.json)
  [[ -f $PROMOTION_EXECUTED/executed.json ]] && evidence+=("$PROMOTION_EXECUTED/executed.json")
  if ((${#evidence[@]} == 0)) || ! ran=$(jq -cs '[.[] | select(.version == 1) | .tasks[]?
    | select(type == "array" and length == 2) | "\(.[0]) \(.[1])"] | unique' "${evidence[@]}" 2> /dev/null); then
    report "no execution evidence from the Full jobs of PR #$PROMOTION_PR; nothing promoted."
    return 0
  fi
  # shellcheck disable=SC2016 # jq variables
  if ! state=$(jq -ce --slurpfile previous "${previous:-/dev/null}" --argjson pr "$PROMOTION_PR" \
    --argjson run "$PROMOTION_RUN" --arg tree "$PROMOTION_TREE" --arg merge "$revision" \
    --argjson now "$now" --argjson window "$((hours * 3600))" --argjson ran "$ran" '
    select(.version == 1 and .run == $run and .tree == $tree and (.toolchain | type == "string" and length > 0)
      and (.tasks | type == "array" and length > 0 and all(.[];
        type == "array" and length == 2 and (.[0] | type == "string" and test("^[@\\w./-]+#[\\w:.-]+$"))
        and (.[1] | type == "string" and test("^[0-9a-f]{16}$")))))
    # A task the planner scheduled may still have been restored on the
    # runner; promote only what a Full job ran.
    | .tasks |= map(select("\(.[0]) \(.[1])" | IN($ran[])))
    | select(.tasks | length > 0)
    | { pr: $pr, merge: $merge, tree, run, toolchain, tasks, promotedAt: $now } as $entry
    | ($previous[0] // {} | if .version == 1 and (.entries | type == "array") then .entries else [] end
      | map(select(type == "object" and .pr != $pr and (.promotedAt | type == "number") and .promotedAt > $now - $window)))
    | { version: 1, entries: (. + [$entry]) }' "$manifest" 2> /dev/null); then
    report "the manifest of PR #$PROMOTION_PR is missing, does not match or names no task its Full jobs ran; nothing promoted."
    return 0
  fi
  mkdir -p "$output" && printf '%s\n' "$state" > "$output/promoted.json" || return 0
  echo 'promoted=true' >> "${GITHUB_OUTPUT:-/dev/null}"
  report "PR #$PROMOTION_PR: $(jq '.entries[-1].tasks | length' <<< "$state") tasks; $(jq '.entries | length' <<< "$state") merges on record."
}

case ${1:-} in
  select) select_results ;;
  executed) executed ;;
  admit) admit ;;
  *) report "unknown command ${1:-}; nothing promoted." ;;
esac
exit 0
