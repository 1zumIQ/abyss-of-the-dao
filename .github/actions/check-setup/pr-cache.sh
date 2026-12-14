#!/usr/bin/env bash
# Exchange this job's GitHub Actions identity for a PR-scoped Turbo token.
#
# Stages: `identity` asks GitHub for an OIDC token, `exchange` posts it to
# the cache Worker and `response` validates the returned token. The log names
# the stage, HTTP status, attempt count and final cache mode, never a URL,
# header, credential or response body. Any failure keeps the job's existing
# Turbo configuration: shared read-only access, or local only without secrets.
#
# Outages (a timeout, a connection error, 429 or 5xx) retry with a fresh
# identity within a bounded time. A 401 retries once with a fresh identity:
# GitHub identities expire, and Workers before the 503 fix in
# tooling/turbo-cache reported a slow key download as 401. Any other 4xx,
# such as the Worker's 403 for an ineligible PR, is final.
set -uo pipefail

attempts_max=${DAOYUAN_PR_CACHE_ATTEMPTS:-3}
budget=${DAOYUAN_PR_CACHE_BUDGET_SECONDS:-45}
delay=${DAOYUAN_PR_CACHE_RETRY_DELAY:-2}
mode=${TURBO_CACHE:-local:rw}

report() {
  local level=$1 message=$2
  echo "PR cache authorization: $message; cache mode $mode."
  if [[ $level == warning ]]; then
    echo "::warning::PR cache unavailable ($message). Continuing with cache mode $mode."
  fi
  if [[ $level == warning && -n ${GITHUB_STEP_SUMMARY:-} ]]; then
    echo "PR cache authorization $message. Cache mode \`$mode\`." >> "$GITHUB_STEP_SUMMARY"
  fi
}

reason=''
if [[ ${GITHUB_EVENT_NAME:-} != pull_request ]]; then
  reason='not a pull request'
elif [[ ${PR_HEAD_REPOSITORY:-} != "${GITHUB_REPOSITORY:-}" ]]; then
  reason='fork pull request'
elif [[ -z ${TURBO_TOKEN:-} || -z ${TURBO_REMOTE_CACHE_SIGNATURE_KEY:-} || -z ${TURBO_API:-} ]]; then
  reason='cache secrets unavailable'
elif [[ -z ${ACTIONS_ID_TOKEN_REQUEST_URL:-} || -z ${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-} ]]; then
  reason='no id-token permission'
fi
if [[ -n $reason ]]; then
  report notice "skipped, $reason"
  exit 0
fi

scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/pr-cache.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
deadline=$((SECONDS + budget))

# Prints the HTTP status, or 000 when curl got no response. Bodies stay in
# the scratch directory.
request() {
  local output=$1
  shift
  local status
  status=$(curl -sS -o "$output" -w '%{http_code}' "$@" 2> /dev/null) || true
  echo "${status:-000}"
}

retryable() {
  [[ $1 == 000 || $1 == 429 || $1 =~ ^5[0-9][0-9]$ ]]
}

attempt=0
unauthorized=0
stage=''
status=''
exhausted=''
while ((attempt < attempts_max)); do
  # Never start a request that the remaining budget cannot finish.
  remaining=$((deadline - SECONDS))
  if ((remaining < 5)); then
    exhausted=', retry budget exhausted'
    break
  fi
  attempt=$((attempt + 1))
  limit=$((remaining < 15 ? remaining : 15))

  stage=identity
  status=$(request "$scratch/identity" --max-time "$((limit < 10 ? limit : 10))" \
    -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
    "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=daoyuan-turbo-cache")
  if [[ $status == 200 ]] && identity=$(jq -er '.value | select(type == "string" and length > 0)' "$scratch/identity" 2> /dev/null); then
    stage=exchange
    status=$(request "$scratch/exchange" --max-time "$limit" -X POST \
      -H "Authorization: Bearer $identity" -H "X-Turbo-Reader: $TURBO_TOKEN" \
      "${TURBO_API%/}/v8/ci/pr-token")
    unset identity
    if [[ $status == 200 ]]; then
      if token=$(jq -er '.token | select(type == "string" and test("^[A-Za-z0-9._-]+$"))' "$scratch/exchange" 2> /dev/null); then
        echo "::add-mask::$token"
        mode='local:rw,remote:rw'
        {
          echo "TURBO_TOKEN=$token"
          echo "TURBO_CACHE=$mode"
        } >> "$GITHUB_ENV"
        report notice "authorized after $attempt attempt(s)"
        exit 0
      fi
      stage=response
      break
    fi
    if [[ $status == 401 ]] && ((unauthorized == 0)); then
      unauthorized=1
    elif ! retryable "$status"; then
      break
    fi
  elif [[ $status == 200 ]]; then
    stage='identity response'
    break
  elif ! retryable "$status"; then
    break
  fi
  if ((attempt < attempts_max)); then
    # Back off 2 s, then 4 s, within the budget.
    pause=$((delay * attempt))
    ((SECONDS + pause + 5 <= deadline)) && sleep "$pause"
  fi
done
report warning "failed at $stage with HTTP $status after $attempt attempt(s)$exhausted"
exit 0
