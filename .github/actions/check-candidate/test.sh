#!/usr/bin/env bash
# Exercise the actual planner and rebuild entry point with an offline GitHub API.
set -euo pipefail
script="$PWD/.github/actions/check-candidate/candidate.sh"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cd "$tmp"
git init -q -b dev-cf
git config user.name Test
git config user.email test@example.invalid
git config commit.gpgSign false
git commit -qm base --allow-empty
base=$(git rev-parse HEAD)
git update-ref refs/remotes/origin/dev-cf "$base"
git switch -qc feature
git commit -qm head --allow-empty
head=$(git rev-parse HEAD)
git commit -qm advanced --allow-empty
advanced=$(git rev-parse HEAD)
git switch -q --detach "$base"

cat > gh <<'FAKE'
#!/usr/bin/env bash
case "$*" in
  'api repos/test/repo/pulls/1')
    jq -n --arg head "$LIVE_HEAD" --arg target "$LIVE_TARGET" '
      {number: 1, state: "open", head: {repo: {full_name: "test/repo"}, sha: $head},
       base: {repo: {full_name: "test/repo"}, ref: $target}}' ;;
  'api repos/test/repo/git/ref/heads/dev-cf --jq .object.sha') echo "$LIVE_BASE" ;;
  *) exit 1 ;;
esac
FAKE
chmod +x gh
export PATH="$tmp:$PATH" GH_TOKEN=fixture GITHUB_REPOSITORY=test/repo GITHUB_OUTPUT="$tmp/output"
export CANDIDATE_PR=1 CANDIDATE_HEAD="$head" CANDIDATE_BASE="$base" CANDIDATE_EXPECTED=''
export LIVE_HEAD="$head" LIVE_BASE="$base" LIVE_TARGET=dev-cf

bash "$script"
revision=$(git rev-parse HEAD)
[[ "$(git show -s --format=%P)" == "$base $head" && "$(cat output)" == "revision=$revision" ]]
git switch -q --detach "$base"
CANDIDATE_EXPECTED="$revision" bash "$script"
[[ "$(git rev-parse HEAD)" == "$revision" ]]
git switch -q --detach "$base"

reject() {
  : > output
  if bash "$script"; then
    echo 'Accepted a stale PR candidate.' >&2
    exit 1
  fi
  [[ ! -s output && "$(git rev-parse HEAD)" == "$base" ]]
}
for CANDIDATE_EXPECTED in '' "$revision"; do
  LIVE_HEAD="$advanced" reject
  LIVE_TARGET=other reject
  LIVE_BASE="$advanced" reject
done
