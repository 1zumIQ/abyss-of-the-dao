# Continuous integration

[Check](../../.github/workflows/check.yml) plans Fast and Full together for
`dev-cf`. Before merging, review **Fast verification** and **Full verification**
on the latest proposed merge. A successful plan alone cannot certify a shard.
This personal repository accepts merge groups but cannot enforce a native queue.

| Event | Coverage |
| --- | --- |
| PR opened, updated, reopened or retargeted to `dev-cf` | Both tiers for affected tasks, including relevant DB lineage, WASM, build and browser checks. Draft and Ready have the same coverage. |
| Mark ready, convert to draft or remove a label | No new run. In-progress checks continue. |
| Add `run-full-e2e` | Request a fresh current-base Check, including DB and WASM, on same-repository PRs. Subsequent commits keep the full scope while labelled. |
| Push to `dev-cf` | Check the integrated revision and populate shared Fast results. When the daily warmup is overdue, one push also runs Full in its place. [Promote](#promoted-results-of-merged-prs) the merged PR's Full results for other PRs. |
| Daily at 08:17 UTC | Warm Full results on the integrated default branch without running browsers on every merge. |
| Merge group | Both tiers, unconditional DB, WASM and production dependency audit. |
| Manual | Fast by default. Select `full` for both tiers or `force` to ignore Turbo hits. Manual access is read-only. |

Keep an agent's PR in draft while iterating. New commits supersede stale work
on the same PR. Different PRs can run concurrently. A title, description or
unrelated label change leaves active checks alone. A full-label request is separate from an in-flight ordinary PR run. Both
tiers still use the cache.

The plan summary identifies the tested merge and its actual base. Review
state changes leave the last result in place, including failures. If the
base has moved, request a fresh full check with the label before merging.
Rerunning an old workflow checks its original revision.

The [full-label dispatcher](../../.github/workflows/check-current-pr.yml)
reads the actual `dev-cf` tip and current same-repository PR head, then
dispatches [Check PR candidate](../../.github/workflows/check-pr-candidate.yml)
with these exact SHAs. The dispatcher never checks out PR code. It runs on
`pull_request` because GitHub [blocks `pull_request_target`](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target)
in public repositories by default, so the proposed merge supplies its
workflow file and a PR with merge conflicts starts no request. The candidate
entry point calls Check with Full enabled and [read-only Actions cache access](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#cache-access-in-reusable-workflows).
This limit applies to every called job, including implicit post-job saves
by pnpm/setup. The caller forwards only the Turbo reader and its configuration.
Ordinary Check runs retain their existing cache policies.
pnpm skips its lockfile check against registry metadata when its verification
log for that lockfile is present, and pnpm/setup caches the log. A candidate
cannot save it, so on a lockfile that `dev-cf` has not verified the planner
shares its log with the run's later jobs as a one-day artifact.

Before checkout, Check requires the candidate caller on `dev-cf` and the
requested base SHA at dispatch. Before planning and each rebuild, it reads
the open PR again to verify the repository, head and target. It compares the
base with the live branch ref because the PR's base SHA can lag behind.
Each runner constructs the same deterministic local merge without changing
the PR branch. A stale request, merge conflict or revision mismatch fails
the check. All selected Fast and Full jobs must pass.

A candidate reuses results of the same PR. It runs on `dev-cf`, so it can
read neither the PR's Actions cache nor its private Turbo namespace, and its
own Turbo writes are disabled. When a signing key is available, the final
aggregate of a successful same-repository PR run or candidate publishes its
signed results as a seven-day artifact named after their key. Before the merge replaces the
trusted checkout, the candidate planner's
[lookup](../../.github/actions/check-candidate/results.sh) reads the open PR
again and downloads the newest such artifact from a successful Check of that
PR's branch and from a successful earlier candidate titled with that PR.
Each candidate checked the live PR head before running PR code, so its
results come from that PR. The planner recomputes the complete plan on the
current base and recomputes each tag from the PR's merge ref, toolchain,
producer key, task and Turbo hash. A task whose exact tag is present skips
execution as a `recorded` result. A Full job starts only for tasks without
one. Another PR's file, a changed hash or toolchain, an altered tag, a
different signing key or a forced run matches nothing, and a failed or
missing lookup reuses nothing. A recorded result does not restore outputs:
a job that needs them restores or rebuilds them through Turbo, and the WASM
comparison still installs the solver. The candidate's own results then
cover every task it checked, so a later candidate after a base advance
repeats only what the advance changed. Replaying the December 13 runs from
their logs, the second
[#1139 candidate](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49166260975)
after a documentation-only base advance would have reused 159 of its
160 scheduled Fast tasks and all 27 Full tasks, starting no browser job
instead of 13 Full jobs (2,215 runner seconds). The
[#1133](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49153376267)
and [#1137](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49160828587)
candidates, whose PR runs checked only the affected tasks on an older base,
would have reused 73 of 78 and 3 of 19 Fast tasks and 11 and 9 of 25 Full
tasks.

When editing Check, validate its Actions expressions and the complete
parsed run name. A plain YAML scalar can silently lose everything after
a space followed by `#`. Actionlint 1.7.12 predates `cache-mode`, so check
the candidate caller separately. From the repository root with actionlint,
PyYAML, Git and jq installed, run

```bash
actionlint .github/workflows/{audit-nightly,benchmark,cache-maintenance,check,check-current-pr,check-promote}.yml
python3 - <<'PYTHON'
from pathlib import Path
import yaml

for path in Path(".github/workflows").glob("*.yml"):
    for job_id, job in yaml.safe_load(path.read_text())["jobs"].items():
        if "uses" not in job:
            assert job["runs-on"] == "ubuntu-24.04", (path, job_id)

with open(".github/workflows/check.yml") as workflow:
    name = yaml.safe_load(workflow)["run-name"]
assert name == "${{ inputs.candidate_pr && format('Check PR #{0} on current dev-cf', inputs.candidate_pr) || 'Check' }}", name
with open(".github/workflows/check-pr-candidate.yml") as workflow:
    caller = yaml.safe_load(workflow)
assert caller["run-name"] == "${{ format('Check PR #{0} on current dev-cf', inputs.candidate_pr) }}"
job = caller["jobs"]["check"]
assert job["uses"] == "./.github/workflows/check.yml" and job["cache-mode"] == "read"
assert job["with"]["full"] is True
assert set(job["secrets"]) == {"TURBO_API", "TURBO_RO_TOKEN", "TURBO_REMOTE_CACHE_SIGNATURE_KEY"}
PYTHON
bash .github/actions/check-candidate/test.sh
```

Use the dispatched run's **Current PR candidate** log (PR, base, head,
revision and tree), not its Actions event SHA, which points to the dispatch
branch. The monitor must recheck current base and head before merging.
A dispatch is additional evidence; it does not override GitHub's required
native checks. The GitHub merge API's expected SHA protects the head, not
the base. A branch policy is needed for atomic enforcement against other
mergers.

[Repository audits](../../.github/workflows/audit-nightly.yml) reports dependency,
duplication and unused-code results in the PR summary. It also reports the
change surface on code and base updates, comparing the checked-out merge
with its first parent. Ready and label changes do not repeat the report. The daily
08:23 UTC and manual runs fail on command errors. Subscribe to GitHub Actions failure
notifications. Duplicate counts follow the repository's advisory jscpd policy.
Reproduce with `pnpm audit:prod`, `pnpm audit:duplicates` and `pnpm validate:unused`.

## Daily Full warmup

Pushes to `dev-cf` populate shared Fast results only. The 08:17 UTC schedule
runs the complete Full plan on the integrated branch with the trusted writer,
so later PRs and candidates can reuse unchanged browser results. GitHub can
delay or drop a scheduled run. On December 13, 2026 the slot started 15.5
hours late ([run 49181441471](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49181441471)
at 23:53 UTC on `abfcb4961`), and the 08:23 Repository audits slot was late by
the same amount. The run itself had write access and ran all 13 Full
workloads.

Every Check planner runs the [warmup check](../../.github/actions/check-setup/warmup.sh)
and reports the newest successful warmup, its revision and its age in the job
summary. A warmup is a successful scheduled Check on `dev-cf`, or a `dev-cf`
push that ran Full in its place, which marks itself with a seven-day
`check-full-warmup` artifact; the check confirms the event, workflow, branch
and conclusion of the run behind a marker. When the newest warmup started more
than 26 hours ago, every run warns. A `dev-cf` push then runs Full on its
revision, unless a scheduled Check is queued or running. Pushes cancel each
other, and the next push finds the recovery's marker, so at most one recovery
runs per overdue day. A failed lookup reports an unknown age and never
upgrades a push. Without pushes nothing changes on `dev-cf`, so the last
warmup's hashes stay current until Turbo's seven-day retention.

## Promoted results of merged PRs

Between a merge and the next daily warmup, the merged PR's Full results are
only in its private namespace, so a later PR with the same task hashes would
run those browser jobs again. On December 12 to 14, 2026 that was 61 of 647
Full jobs in PR runs and candidates (3.2 of 33.5 runner hours), mostly in
PRs that change global inputs and plan every task.

The final aggregate of a successful same-repository PR run or candidate publishes a
seven-day `check-manifest-v1-<tree>` artifact named after the tree it tested.
It lists the toolchain and the ID and Turbo hash of each output-free Full
task the planner scheduled. Tasks with outputs, such as builds, never
appear: a result alone cannot restore files. Neither do tasks the run reused
from an earlier run of the PR, a signed artifact or another merged PR,
because that evidence belongs to the run that produced it. The plan alone
does not prove that a task ran: when the planner could only read shared
results, a Full job can still restore the PR's earlier result. So each Full
job of a run with a manifest writes Turbo's run summary and publishes a
seven-day `check-executed-v1-<job index>` artifact with the tasks that missed
the cache and passed there.

[Promote PR checks](../../.github/workflows/check-promote.yml) runs on each
`dev-cf` push without checking out or running PR code. Its
[script](../../.github/actions/check-setup/promote.sh) requires exactly one
PR into `dev-cf` merged as the pushed commit and a manifest named after that
commit's tree from a successful Check of that PR: a `pull_request` run of
its branch at its merged head, or a current-base candidate titled with it.
A candidate runs the Check workflow of the `dev-cf` commit it was dispatched
on, so the promoter also requires that neither `check.yml` nor
`check-pr-candidate.yml` changed between that commit and the merge.
Equal trees and workflows mean the run used the merged workflow and planner,
so its manifest is trusted, but only for the tasks that some job's
`check-executed-v1` evidence names with the same hash. A base that moved
after the last Check, a missing or mismatched manifest, missing evidence or
any lookup failure promotes nothing.
Admitted tasks join the previous records in the seven-day
`check-promoted-v1` artifact, which keeps the newest entry per PR and drops
entries older than seven days. Promoter runs never overlap. When a later
push replaces a pending promotion, that merge stays unpromoted.

A PR run's or candidate's planner [downloads](../../.github/actions/check-setup/promoted.sh)
the newest records from a successful promoter push run on `dev-cf`. A task
without a usable PR or signed result whose toolchain, task ID and Turbo hash
match an entry admitted in the last seven days skips execution as `promoted`, and the Full summary names the
PR and merge commit. Turbo's hash already covers the toolchain, retry
setting, Playwright arguments and `CLOUDFLARE_ENV`. The PR does not record a
promoted task in its own results or manifest. Pushes, the daily warmup and
merge groups never read the records, so the warmup still executes and signs
every task. A forced run ignores them, and missing or unreadable records
schedule the task as before.

Set the repository variable `DAOYUAN_CHECK_PROMOTION` to `off` to stop the
promoter, the planner lookup and the collection of execution evidence.
Removing it resumes from the newest records still within retention.

## GitHub-hosted runners

All workflows use the standard [GitHub-hosted Ubuntu 24.04 runner](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
In a public repository its x64 VM has four CPUs and 16 GB of RAM.
Keep `runs-on: ubuntu-24.04` in the workflows so the planner and every
execution job use the same image. The Full matrix selects tasks, browsers
and checkout depth. It cannot change the runner label.

Fork PRs run the same affected checks without repository secrets. They use
local Turbo storage and can read promoted results. They skip the PR token
exchange and publish no promotion evidence. The label dispatcher and the
promoter accept only same-repository branches.

The planning job selects affected tasks before verifying cached results,
allocating execution runners or installing browsers. On a PR it verifies the checkout SHA and the proposed merge's
second parent against the workflow revision and PR head. The first parent
is the actual base for task selection and integrity checks. The event's
base SHA can predate a newer merge into `dev-cf`. Fast verifies the planned
revision and Full requires Fast to pass. Cache reuse counts are informational.
Unrelated workflow files and browser fixtures alone do not select database
or WASM integrity checks. An ignored metadata event publishes no check with
the name of the planner or either aggregate. Small changes run on the
planner unless Full jobs are waiting or the shard needs the pinned
pre-rebaseline migration tree. Only that Fast shard fetches full history.
Fast targets 120 units of estimated work per four-core shard, capped at six
shards. The two [initial](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49716460658)
[checks](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49717532936)
of #1233 carried weights of 159 and 65. The former now splits across two
runners, while the latter still needs one. Refresh the
[weights](../../tooling/verification/ci-plan/weights.json) with
`pnpm check:ci weights` after a representative run, and the group tasks with
`pnpm check:ci groups` after changing a unit test group. Workshop's and Editor's
unit suites run as one task per [unit test group](../development/writing-tests.md#unit-test-groups)
and the ungrouped `test:unit`, each with its own weight, so a change schedules
only the groups whose loaded files or dependencies it touches. Each shard divides its
cores among active Turbo tasks. Oxlint threads and concurrent TypeScript
projects use that share via `DAOYUAN_STATIC_WORKERS`. Four cores allow two
two-worker Vitest pools or one four-worker suite. Runtime probes stay serial.
The generated WASM comparison against Git accompanies the solver on one runner
and still runs when the artifact is restored.

GitHub schedules the [Full matrix](../../tooling/verification/ci-plan/full.ts)
as runners become available. A cold Check can run six Fast shards and up to
14 Full jobs at once. Once the planner has assigned six Full jobs, it can
pair Tavern transport and World map with Workshop runtime, and Native lint
smoke with Character Creator, to share setup. Each group runs serially with
independent Turbo hashes. A failed task leaves unrelated tasks runnable
and fails the job. An isolated smoke test never installs a browser.

Check installs Chromium's headless shell and the requested WebKit builds.
The [installer](../../.github/actions/check-setup/install-browsers.sh) downloads
the pinned binaries while Playwright installs the system libraries. Once
both finish, Playwright validates the host using the downloaded binaries.
On #1233, downloading Chromium and FFmpeg took about four seconds in
Capabilities and the system packages took 23 seconds. Auth also needed
WebKit and spent about ten seconds on downloads and 49 on system packages.
During installation on hosted VMs, apt uses the Ubuntu source and its
signing keys from the runner image. This keeps failures in unrelated feeds
from blocking browser jobs. The installer removes the temporary apt
configuration on exit.

Builds and tests that use dataset history keep full checkouts. The five [Wiki suites](../../e2e/fixtures/wiki-suites.ts)
each have a job and a cache key. Verification's `test:repo-tasks` checks
that every spec belongs to exactly one suite and that its hash includes
the files it loads (see [browser suite inputs](#browser-suite-inputs)).

| Job | Zones | Workers / cores | Coverage |
| --- | --- | --- | --- |
| Wiki pages | Wiki | 2 / 4 | Gallery, APIs, paint, scrolling and sidebar |
| Wiki routing | Wiki | 2 / 4 | Modal navigation, history and background identity |
| Wiki layout | Wiki | 2 / 4 | Layout parity and portrait switching |
| Wiki cross-zone | Wiki, Scripts, signed Workshop fixture | 3 / 4 | Proxy, locale, embeds and sign-in |
| Wiki fixtures | None | 4 / 4 | Standalone browser fixtures |

The root Playwright config keeps commit metadata and disables automatic PR
diff capture. Playwright's depth-one fetch of the PR base marks a full
checkout as shallow before the Wiki server starts. The Wiki seed requires
complete Git history to trace each card through renames to its source commit.

Each Wiki-only job warms the routes it needs. Isolated CI shares one 180 s
warmup budget across all routes. At the deadline the fixture closes the
browser and runs the tests, which still enforce their own limits.
Routing and layout distribute
cases from the same file across workers, including the 38 parity cases.
Two browsers per Wiki server leave resources for compilation and hydration.
Every suite that retries in Full CI records Playwright traces on the first
retry. Passing tests avoid collecting DOM snapshots
during keyboard navigation, repeated page loads and CPU-throttled
interactions. Without retries, these suites retain traces on failure.
Each job's arguments are part of its Turbo hash. In the
[original Capabilities job](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49716460658/job/153149817457),
Editor started 199 seconds into a 356-second job. Editor & Previewer now
starts both long suites together. Capabilities runs Registry, Notifications,
Workshop Client, UI and Release Presentation, two at a time. Each suite keeps
its own Turbo task, so a partial hit still runs only the misses.
The focused Navigation cases run in Editor & Previewer and Workshop composition.

Wiki cache acceptance and the three interaction and pixel checks depend on
one local Preview compilation. They run serially on the same VM. Reproduce the interaction
checks with `pnpm test:perf:wiki`. Only the separate benchmark measures speed
targets. Use `pnpm verify:local` for the complete local release gate.

## Browser benchmarks

[Browser benchmarks](../../.github/workflows/benchmark.yml) runs on Tuesdays
at 10:17 UTC, on manual dispatch and on PRs labelled `run-benchmarks`.
This independent job has no dependency on Fast or Full verification.
It reports historical target overruns as warnings. Missing measurements,
crashes, bad fixtures and failed behavioral assertions fail the benchmark.

Run `pnpm benchmark` through the verification slot on an idle machine.
Install Chromium with `pnpm exec playwright install chromium` first.
The command runs the optimized Wiki Preview bundle with local Wrangler
bindings and catalog image fixtures, then the Registry production React
fixture. It uses one browser worker, no Turbo replay, no retries and no
tracing. No application is deployed.

PRs compare the proposed merge and its first parent on the same GitHub-hosted VM.
For local comparisons use `pnpm benchmark --base-dir /path/to/base` with
dependencies installed in both checkouts. Manual runs can supply a full
`base_sha`. Each compatible revision gets one warmup followed by at least
three measured rounds with alternating order. With no baseline, a baseline
without the harness or a different Playwright version, read the results as
absolute observations only. They cannot establish a regression.

Read the job summary and download the browser samples artifact within 14 days.
Locally see `.daoyuan/benchmarks/`. Each report identifies commits, build mode,
CPU, load, browser version, CPU throttle and warmup. Completed rounds preserve
raw observations. Compare the median, range and relative change. Both
revisions use the same Chromium and CPU throttle. Each revision counts
overruns against its own target, and the table shows the candidate target. A zero
baseline has no percentage change. Do not infer device performance from
desktop Chromium or set a new gate from one runner.

## Layered performance benchmarks

The benchmark is split into three layers so a browser regression is not
mistaken for a Worker or database regression.

| Layer | CPU | Elapsed time | Memory |
| --- | --- | --- | --- |
| Browser | Chromium `TaskDuration` on the renderer main thread | Existing interaction timings and probe elapsed time | JavaScript heap peak, page total memory when supported, DOM/document/listener peaks, and Long Task totals |
| Worker | `process.cpuUsage()` around the local Worker-compatible profile | Profile wall time | Node RSS after each measured batch, which is a local Worker-process proxy |
| Production PostgreSQL | Client CPU time | `EXPLAIN (ANALYZE, BUFFERS)` wall and execution time | Client RSS. PostgreSQL backend peak memory and per-query CPU are reported as unavailable unless the database supplies a separate approved telemetry source |

The Worker and PostgreSQL profiles are read-only. The Worker profile uses the
existing synthetic registry workload. Run it with

```bash
DAOYUAN_BENCHMARK_NODE=current \
  pnpm --filter @daoyuan/workshop profile:registry-download-cpu
```

For a PostgreSQL workload, put one `SELECT`, `WITH`, or `VALUES` statement in a
file and provide three data nodes. The Production URL is refused unless the
explicit read-only guard is set.

```bash
export DAOYUAN_BENCHMARK_SQL_FILE=/absolute/path/to/query.sql
export DAOYUAN_BENCHMARK_PRODUCTION_DATABASE_URL='postgresql://…'
export DAOYUAN_BENCHMARK_HISTORICAL_DATABASE_URL='postgresql://local-snapshot…'
export DAOYUAN_BENCHMARK_CURRENT_DATABASE_URL='postgresql://local-snapshot…'
export DAOYUAN_BENCHMARK_ALLOW_PRODUCTION_READ=true
pnpm --filter @daoyuan/workshop profile:postgres-layers > .daoyuan/benchmarks/postgres.json
```

The PostgreSQL runner starts a `READ ONLY` transaction, rejects multiple
statements and write-leading statements, runs warmups, and then records at
least three samples per node. Its output includes the query plan and buffer
counts. The reported CPU and RSS are the client-side measurements. `EXPLAIN`
does not expose PostgreSQL's per-query CPU or peak backend memory, so those
fields remain `null` instead of being presented as database measurements.

Native Tavern installation profiling uses the same browser probe around the
first mixed installation. It records the renderer CPU time, JS heap peak,
page total memory when Chromium exposes `measureUserAgentSpecificMemory`, DOM
and document peaks, event-listener peaks, and Long Tasks. A browser that does
not expose the page total memory API keeps `totalMemorySupported` false and
does not treat JS heap as the whole client process.

Artifact downloads keep the desktop window at 16 MiB and four concurrent
requests. A client that reports four GiB or less through `navigator.deviceMemory`
uses an 8 MiB window and two concurrent requests to reduce installation memory
pressure while retaining the normal desktop throughput.

### Three comparable data nodes

Use one immutable snapshot for the two local nodes and keep the live
Production node read-only.

1. Capture the current Production database with `pg_dump --format=custom
   --no-owner --no-acl` into a local, access-controlled path. Do not commit the
   dump or put its URL in a report.
2. Restore that dump into a local PostgreSQL instance for the historical
   commit and current working tree. Record the exact dump checksum and commit
   SHA in the benchmark metadata.
3. Check out the historical commit in a separate worktree and start its Worker
   against the restored snapshot. Start the current Worker against the same
   snapshot. Keep the live Production URL as the third node for read-only
   PostgreSQL comparison.

The browser report already records the code revisions and keeps raw samples in
`.daoyuan/benchmarks/`. When the same browser workload is served by the three
nodes, retain the node name and snapshot checksum alongside each report. Do
not compare a live Production dataset with a different local fixture without
calling out the data-size difference.

### Tavern install benchmark

The #1308 browser install benchmark (`pnpm benchmark:install`) measures the
first signed mixed installation. Generate a [signed script fixture](../../packages/tavern-runtime/e2e/README.md#native-script-installation)
once for both revisions. Append `--heavy` to the generator command for three
4.5-million-character scripts in the initial installation. Pass the
[fixture create flags](../../apps/scripts/e2e/character-creator/README.md)
after `--`. Each run starts a fresh isolated Tavern and Chromium and stops
its own Tavern even if an assertion fails. For one diagnostic run only,
set `OPENING_TAVERN_FIXTURE` and use `--runs 1` without create flags.

```bash
SCRIPT_INSTALL_FIXTURE=/absolute/path/to/script-install-fixture.json \
pnpm benchmark:install --node current --runs 6 -- \
  --dependencies /absolute/path/to/SillyTavern/node_modules
```

Use `--with-card-regexes` before `--` to include the original scoped Regexes
of the registered opening card used by the test. Compare the same data and
options across revisions. Trace recording is disabled for the benchmark.
Use the ordinary native suite to investigate timing-sensitive failures with
tracing enabled. Each sample under `.daoyuan/benchmarks/` records the commit,
data label, browser version, stage timestamps, renderer task time, sampled JS
heap, Long Tasks and renderer RSS where `ps` is available.

Page time spans initial capture to decoded result. Preview and handoff
include Worker import, local signed Registry and ReleaseDocument reads,
resolution, plan creation and delivery to the controller. The outer operation
also includes test transport and probe shutdown. The benchmark excludes remote
download, Workshop UI and completion of the scheduled chat refresh. Do not
add memory peaks across stages.

### Tavern Save benchmark at production scale

`pnpm benchmark:tavern-save` measures the #1308 Save path over the host data
of the heaviest observed users, not over unit-test fixtures. A deterministic
generator in `packages/tavern-runtime/testing/performance/large-host.ts` builds 1,500
global and 200 preset Regexes with replacement bodies up to 600 KB, 150
character Regexes, 12 Tavern Helper script bundles, a 6,000-entry primary
Worldbook and a pretty-printed settings response that carries the same global
Regexes and Helper scripts. The text mixes CJK, markup, quotes, backslashes and
newlines, so escaping and UTF-8 widths match real hosts.

Each run starts a fresh Node process with `--expose-gc` and drives the real
controller, owner bridge and adapter over the Tavern Helper host fixture
through these phases: settings read, capture, install prepare, install apply,
Worker snapshot decode, recapture, toggle prepare and toggle apply. For each
phase it records wall time, process CPU, peak RSS rise from a 1 ms sampler
thread, heap at the end of the phase and heap retained after two forced
collections.

```bash
pnpm benchmark:tavern-save --node current --runs 6
pnpm benchmark:tavern-save --scale small --runs 1
pnpm benchmark:tavern-save --runs 1 --profile capture,install-apply
```

The runner writes `run-N.json` per process, `environment.json` with the commit,
dirty flag, machine, Node version, scale, seed and data sizes, and a
`summary.md` table of median [min–max] values to
`.daoyuan/benchmarks/tavern-save-<time>-<node>-<scale>/`. `--profile` adds a
`node:inspector` CPU profile per named phase next to the run file. The `small`
scale only checks that the harness still runs; its numbers say nothing about
#1308. To compare revisions, run the same command from each checkout on the
same machine. The benchmark has no thresholds and is not part of CI, because
its numbers depend on the machine.

## Scheduled cache maintenance

[Cache maintenance](../../.github/workflows/cache-maintenance.yml) runs daily
at 04:37 UTC on the original repository's `dev-cf` branch. Manual dispatch
previews by default. Select **apply** to delete. Set the repository variable
`CACHE_MAINTENANCE` to `off` to suspend both jobs. Runs never overlap.

- GitHub Actions caches qualify only under an exact `refs/pull/N/merge` ref.
  Delete by ID, largest first, at most 500 per run, with a second between
  requests. The next run picks up any remainder.
- Turbo considers only `daoyuan-ci-pr-N/<hash>` in the cache bucket. Both jobs
  batch PR lookups and require a GitHub merge timestamp at least one hour old.
  Keep open and closed-unmerged PRs, branch caches, shared Turbo artifacts
  and Actions artifacts. Historical key migrations are one-time operations.
  The [seven-day expiration](./workers-build-cache.md#service-deployment-and-retention)
  still covers abandoned Turbo entries.
  Delete up to 1,000 objects per S3 request and verify the remaining keys.

Wiki and Workshop run [Response Store retirement](./response-store-retention.md#scheduled-retirement)
in Cloudflare Workflows. The Actions switch does not pause those schedules.

Only the GitHub cache job gets Actions write access. Only the R2 job uses
the `cache-maintenance` environment. Restrict that environment to the
`dev-cf` branch with no tag rules. Set `CLOUDFLARE_ACCOUNT_ID`,
`CACHE_CLEANUP_TOKEN` and `CACHE_R2_ACCESS_KEY_ID` there. Use an account
token with Bucket Item Read/Write only for the Turbo cache. The access key ID is that
token's ID. Derive its S3 secret in memory. Never use deployment credentials.
Neither job installs project dependencies, runs PR code or uploads inventories.
Public summaries contain counts and byte totals. Reproduce the selection
tests with `node --test .github/actions/cache-maintenance/*.test.mjs` on Node 24+.

## Remote cache

The [cache Worker](../../tooling/turbo-cache/README.md) serves signed Turbo
artifacts from the existing private R2 bucket for seven days. The pnpm store
and Cargo use separate GitHub Actions caches. The planner and workspace
stores each have their own key based on OS, architecture and lockfile.
Restore the selected store before `pnpm/setup` to reuse the pinned Node
runtime. Save a missing key after dependency setup, before running checks.
Candidates only restore caches. A store hit still requires archive
extraction and dependency linking on each fresh VM.

The [solver toolchain](../../.github/actions/solver-toolchain/action.yml)
keys Cargo's registry and native target directory on the toolchain file,
lockfile, installed `rustc -vV` and a digest of the Cargo settings that choose
the crate source. Cargo names registry directories after that source and
hashes those paths into native fingerprints. Switching registries therefore
requires a separate cache entry. Only a job where Cargo actually ran saves
a missing key, and a candidate never does. The resolver's WASM output stays in `solver/target`
and is compiled in every job that builds it.

Plan first checks for the exact workspace store key without downloading it.
On a miss it primes the full store before fanout. On a hit,
`bootstrap.sh --ci-plan` installs the root tools from a separate `pnpm-plan-` cache
and validates the frozen lockfile. The planner saves that small store before
restoring the workspace store into the same path for any inline Fast tasks.
A Turbo hit for every task still requires the selected WASM comparison with
Git, which only needs root tools. Execution jobs use the usual `--ci` install.

Checkouts leave [Git LFS files](../development/local-development.md#1-install-dependencies)
as pointers. Check setup restores their objects from an Actions cache keyed on
the pointers, and bootstrap downloads only what the cache lacks. The planner
runs first and saves a missing key, so a change to an asset is downloaded once
rather than by every job. A candidate never saves it.

Turbo owns task hashes and build outputs. On ordinary PRs the planner runs
[`turbo query affected`](https://turborepo.dev/docs/reference/query#affected)
between the first parent and the proposed merge. The root
[`affectedUsingTaskInputs`](https://turborepo.dev/docs/reference/configuration#affectedusingtaskinputs)
flag selects individual tasks and follows their dependencies across workspaces.
Keep the task inputs current when moving fixtures or adding cross-package reads.
Verification's `test:repo-tasks` and `test:repo-docs` read which paths exist
and hash a digest of the path list rather than every file. The affected query
matches changed files against task inputs, so the planner also selects them
when the change adds, deletes or renames a path.
Verification's runtime, probe, Wiki selection, fixture and documentation
checks ignore changes to the CI planner, change reports, test groups and
profiling tools. The configuration suite still hashes the workspace graph
it imports. The task suite hashes the Full workload list, Git helper and test
group definitions. Source, reference and import scans retain their broad inputs.
The planner keeps the path-based DB and WASM requirements. Changes to the
planner, Check workflow, task definitions or shared toolchain can request all
tasks. A failed query fails planning. Daily and merge-group runs check the
integrated tree without a PR filter.

Both tiers resolve executable targets with `--dry=json`. Only selected targets
can enter the signed results index. An unaffected workload is excluded from
the cache hit count. A docs-only PR can pass Full with zero matrix jobs even
on a cold cache. Full and integrity tasks hash the runner environment,
distribution, architecture, Node and pnpm versions through `DAOYUAN_CI_TOOLCHAIN`. Suites
that honor the retry setting hash it too. Each Wiki suite passes its own
arguments to planning and execution. Jobs with identical arguments and
environments share a Turbo dry run. Their cache checks and job selection
stay independent. A partial hit schedules only missing
targets, such as one Auth flow. Turbo still restores or rebuilds dependencies
on the consuming runner. The WASM Git comparison and dependency audit run
whenever selected, regardless of prior results.

A remote metadata hit alone cannot skip a task. On a PR, the planner first
looks for an exact [signed result](../../tooling/turbo-cache/README.md#wire-lineages)
from an earlier successful aggregate. The Actions cache key includes the
platform, PR, run and attempt. Each tag binds the key, merge ref, toolchain,
task ID and Turbo hash. Only the final requested aggregate saves the index
after every required job passes. Trusted and manual events never restore it.
The index contains no commands, logs or build files. A changed hash, expired
Turbo entry or forced run cannot reuse a tag. A current-base candidate reads
the same index from run artifacts as described above. It cannot see the PR's
Turbo entries, so it reuses a matching tag without one.

For hits without a matching tag, the planner streams the compressed artifact
and verifies [Turbo's signature](https://github.com/vercel/turborepo/blob/v2.11.14/crates/turborepo-cache/src/signature_authentication.rs#L75-L100)
without extracting files. This also recovers successful tasks from a partially
failed run. The first lookup on a PR and trusted runs can download build
archives. Missing, expired, corrupt or unavailable artifacts and reads
exceeding the budget schedule the task. Each lookup batch (each Fast stage,
the shared Full targets and each Full job with its own arguments or
environment) has 30 seconds from its first lookup, and the separate Full dry
runs run concurrently. The Full summary names why each task was scheduled.
The **Cache verification** table counts each batch's verdicts, when it
started and the budget it had left, together with the job's cache access, so
a PR authorization failure reads differently from a slow verification.
The summary identifies the certifying PR run and attempt or the uploader-reported SHA. That SHA is
unsigned diagnostic metadata. The Worker does not report which team supplied
a download. A pnpm store hit only avoids dependency downloads.

Roll out the [Worker authorization patch](../../tooling/turbo-cache/README.md#pull-requests)
and its Worker-only `TURBO_PR_SIGNING_KEY` before switching workflows.
An eligible PR exchanges its GitHub Actions identity and reader credential
for a short-lived token on each runner. The Worker checks the shared team
first and restricts private writes and fallback reads to the signed PR ref.
No other PR, trusted job or Workers Build reads those results. Check setup's
[exchange](../../.github/actions/check-setup/pr-cache.sh) logs the stage
(`identity`, `exchange` or `response`), HTTP status, attempts and resulting
cache mode, never a URL, header, credential or body. Timeouts, 429 and 5xx
retry with a fresh identity for up to three attempts within 45 seconds. A
401 retries once and any other 4xx is final. A failed exchange warns, adds
the reason to the job summary and falls back to shared reads. Without
secrets, jobs use local Turbo only.

| Client | Access to `daoyuan-ci` |
| --- | --- |
| Trusted `dev-cf` pushes, daily runs and merge groups | `TURBO_RW_TOKEN` in the `turbo-cache-write` GitHub environment, restricted to `dev-cf` and `gh-readonly-queue/dev-cf/*` |
| Wiki and Workshop Preview Builds | Read/write with the CI team signing key and the writer in encrypted trigger variables |
| PR and manual jobs | Repository `TURBO_RO_TOKEN` for the shared team. Only a verified PR can also write to its private namespace. |
| Workstations and Claude/Codex Cloud | Read-only token from the platform's private runtime configuration |

Set the repository variable `TURBO_TEAM=daoyuan-ci`. Store the cache service
origin in the `TURBO_API` Actions secret so GitHub masks it in logs. Store
`TURBO_REMOTE_CACHE_SIGNATURE_KEY` as a secret for this team. Never reuse Production
credentials. Read access covers
all artifacts in a team, including any cached logs and source maps. Keep
secrets out of task outputs. Turbo's signing key authenticates downloads.
Only the Worker grants upload permission.

For local and [cloud](./cloud-development.md#read-only-turbo-cache) commands,
export those two variables, the signing key, `TURBO_TOKEN` with the read-only
credential, and `TURBO_CACHE=local:rw,remote:r` into the command environment.
Root Turbo commands read the process environment. A template file alone
does not enable remote caching. On a workstation provisioned with the private
profile at `~/.config/daoyuan/turbo-ci.env`, use the pinned Node runtime:

```bash
pnpm exec node --env-file="$HOME/.config/daoyuan/turbo-ci.env" --run typecheck
```

To verify reuse, compare two runs on the same revision with fresh, distinct
`TURBO_CACHE_DIR` directories. Check Turbo's remote mode and task counts.
Static checks share hashes across CI and developer environments. Unit and
build tasks still hash their relevant environment, platform and build inputs.
The [Workers Builds wrapper](./workers-build-cache.md) admits hosted builds
separately. Never put a write token into a developer profile or agent snapshot.

## Timing

Measure hooks separately from Git transport and queue wait separately from
job execution. Compare cold and warm runs of the same SHA. Use the last
required job completion for wall time, not the sum of shard durations.

For completed Check and Repository audits runs, use an authenticated GitHub
CLI with Actions read access. Supply every run ID for the change, including
superseded runs and the integrated push. For example, to inspect #1075 Check
from draft through push, run

```bash
pnpm exec node tooling/verification/test-profile/ci-runs.ts 48957587907 48957673622 48958742744
```

The JSON includes each attempt, initial wait, job queues, runner names,
setup and execution steps, and total runner seconds.
Post-job work contributes to runner time. Use the final attempt's elapsed
time for the whole run. Standard `ubuntu-24.04` compute is free when the
run API reports a public repository. The estimate excludes storage, keeps
historical Jog rates for the older samples below and returns `null` for
unknown rates. Check browser logs separately for test retries and the
runner report for CPU, memory, throttling, I/O and OOM counters.

| Measurement | Target | First measurements |
| --- | --- | --- |
| Staged checks | 5 s | 0.54–1.60 s for two TypeScript files |
| Pre-push | 15 s | No blocking hook |
| Core cloud setup | 30 s | 12.64 s with a warm pnpm store |
| Unchanged Claude startup | 5 s | 0.67 s |
| Fast verification | 5 min | 8m50s on the first cold PR |
| Full verification | 10 min | 10m59s on the first labelled draft, failed |

The [rollout record](https://github.com/1zumIQ/abyss-of-the-dao/issues/1068) tracks later measurements.
Hook and setup timings used isolated local macOS checkouts. Repeat
`time pnpm bootstrap:cloud` and the [session smoke test](./cloud-development.md#minimal-smoke-test-and-acceptance)
on published cloud images. Older GitHub runner samples include a
[12m 51s PR shard](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48252679446/job/148127548356)
and a [14m 14s push shard](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48257275481/job/148142752996).
The [labelled draft](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48935576873)
and [Ready transition](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48938803657)
on merge `35dca39b4` both launched 17 Full workloads. The latter took 552 s
to the aggregate result and used 4,444 runner seconds. At the
[Jog standard rates](https://usejog.com/docs/pricing/) the Full estimate is
$0.12964 before credits. This is one transition, not a typical PR baseline.

### Hosted reuse observations

These samples predate the signed planner index. Times run from creation to
the last required result. Jobs exclude skipped placeholders and separate audits.

| Check run | Proposed merge | Fast hits | Full groups reused | Jobs started | Elapsed |
| --- | --- | ---: | ---: | ---: | ---: |
| [#1069 docs only](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48935566698) | `35dca39b4` | 199/200 | — | 2 | 83 s |
| [#1073 labelled draft, Wiki 1/2 failed](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48948013542) | `5b0e45e65` | 200/204 | 0/12 | 16 | 705 s |
| [#1073 Wiki, CI and docs update](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48949405377) | `fe9f7bce0` | 195/204 | 8/12 | 8 | 610 s |
| [#1073 Ready with label](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48950324032) | `fe9f7bce0` | 204/204 | 12/12 | 3 | 125 s |
| [#1074 Ready after Fast only](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48953415716) | `44dba261b` | 201/204 | 0/12 | 14 | 621 s |

The docs run used the former Fast-only index. The Wiki update started both
Wiki shards, Wiki performance and Native lint smoke. Ready started no Fast
shards or Full matrix jobs. The next PR ran the same Wiki hashes again.
The historical logs do not identify the source of each Turbo hit. The
mixed update cannot isolate the impact of a single fixture edit.

### Baseline before task selection

These three changes used separate PR caches. Totals include all Check
attempts, failures and the integrated push. They exclude Repository audits,
nightly runs and benchmarks. USD estimates use [standard Jog rates](https://usejog.com/docs/pricing/)
before credits. The links identify the inputs for the timing command above.

| Change | Check runs in order | Runner seconds | Estimated USD |
| --- | --- | ---: | ---: |
| #1075 | [Draft](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48957587907), [Ready](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48957673622), [push](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48958742744) | 3,225 | 0.10542 |
| #1078 | [Draft](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48974984173), [Ready failed](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48975622393), [plan failed](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48976451139), [update](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48978060005), [push](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48979409714) | 6,962 | 0.22024 |
| #1079 | [Opened ready](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48975023286), [push](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48975930356) | 2,582 | 0.07460 |

The #1075 Ready run spent 184 of its 662 seconds waiting for the first
runner. The #1079 PR took 512 seconds. Its Capabilities and Wiki performance
jobs used 384 runner seconds with the same target hashes as #1075. These
samples establish the old costs only.

For [the 50% goals](https://github.com/1zumIQ/abyss-of-the-dao/issues/1072),
compare the same workloads and cache states. Record creation to the final
required result, time queued, actual runner names, setup and execution,
first-attempt failures, retries and cancellations. The job summaries include
CPU, memory, I/O and OOM counters where available. Sum each job's seconds
times its runner rate, including superseded attempts. Compare per-update
and per-merged-change totals including trusted warmups, and verify actual
charges separately. Separate cold starts, Ready transitions, targeted and
documentation updates. Do not compare a cold Full run with a warm docs edit.

### Wiki suite split

[#1082](https://github.com/1zumIQ/abyss-of-the-dao/pull/1082) replaced the two
Wiki apps shards with three suites. Its
[cold run](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48989848708)
missed every Full target and took 480 s to the aggregate result:

| Job | Runner | Tests | Route warmup | Job seconds |
| --- | --- | ---: | ---: | ---: |
| Wiki pages | `jog-4vcpu` | 87 | 12 routes, 16.5 s | 361 |
| Wiki cross-zone | `jog-4vcpu` | 35 | 16 routes, 23.2 s | 243 |
| Wiki fixtures | `jog` | 59 | none | 170 |

The three jobs used 774 runner seconds ($0.02756). The two shards used 866
seconds ($0.03464) in [#1080](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48981464402)
and 628 seconds ($0.02512) in an [#1078 update](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/48978060005),
so a cold run costs about the same. The saving comes from partial changes. A
Workshop or Scripts change reruns only cross-zone, a spec reruns only its
suite, and Check-IP or notification changes rerun none. Replaying the changed
paths of the 40 dev-cf merges before #1082 changed the old task's hash on 33.
The new hashes changed on 26 (fixtures), 27 (pages) and 33 (cross-zone),
mostly through the Wiki's own dependency graph.

### Wiki pages before the second split

The 100 Check runs from [49119469466](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49119469466)
through [49221071968](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49221071968)
(December 13–14, 2026 UTC) ended with 78 successes, five failures, nine
cancellations and eight skips. Seven runs had a second attempt. The table
uses only first-attempt jobs that finished with success or failure, even
when a rerun changed the final result. Times include setup and cleanup and exclude queueing.

| Job | Executions | Failures | Median seconds | Max seconds |
| --- | ---: | ---: | ---: | ---: |
| Wiki pages | 27 | 3 | 334 | 645 |
| Wiki cross-zone | 32 | 0 | 280 | 428 |
| Wiki fixtures | 28 | 2 | 119.5 | 240 |
| Wiki performance | 21 | 1 | 163 | 215 |

Wiki pages was the longest job in 24 of 27 runs where it completed.
The median VM CPU busy fraction was 64.1%, median cgroup peak memory
10,015 MiB and maximum 11,181 MiB. No VM reported an OOM kill.
[490 s](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49122887046/job/151108398080),
[645 s](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49200879583/job/151358626657)
and [519 s](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49213323460/job/151398366342)
all hit the 30 s Gallery routing limit. Changelog hydration and modal
paint also failed on at least one attempt in each job. The Gallery test
now checks history, version switching, direct navigation and internal
URLs separately. The split keeps the existing timeout overrides for cold modal routes.

Other first-attempt failures had different causes.

- The [portrait keyboard test](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49219327001/job/151417514302)
  timed out twice. An [earlier change](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49122238970)
  failed viewport and quota assertions after capacity changes. See the
  [portrait controls](https://github.com/1zumIQ/abyss-of-the-dao/commit/7e221cd9f)
  and [quota fixture](https://github.com/1zumIQ/abyss-of-the-dao/commit/a7ad69e6a) fixes.
- The affected-gate test timed out in [49120433748](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49120433748/job/151100850885)
  and [49156373709](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49156373709/job/151215054390).
  Each workspace filter now has its own test and the two Editor cases share one graph.
- [Suite discovery](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49162094005/job/151233139844)
  failed to import the suite registry. The focused selector now runs the pinned
  Playwright CLI directly, with at most two concurrent listings.
- Character Creator measured the Start button while the sheet was moving in
  [49125680803](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49125680803/job/151117142349)
  and [49128082654](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49128082654/job/151124952334).
  [4733027f8](https://github.com/1zumIQ/abyss-of-the-dao/commit/4733027f8) waits for the animation.
- [Miniflare](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49218132284/job/151413890162)
  rejected `cross_version_cache`. The [follow-up](https://github.com/1zumIQ/abyss-of-the-dao/commit/bbd96e2264b34ad147a87ca52565d1d84133c04b)
  maps the Wrangler setting to `crossVersionCache`.
- [One failed push](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49124423904)
  returned no jobs.

For a cold comparison, measure the last of the three Wiki-only jobs and
their combined runner seconds. Each extra job pays for setup and a Wiki
server. Compare the Full aggregate separately since cross-zone may finish last.

### Browser suite inputs

[#1145](https://github.com/1zumIQ/abyss-of-the-dao/issues/1145) keyed the
bundled browser suites on what they load. A suite that bundles a few modules
of a package depends on that workspace's `sources` task instead of its
`transit` chain. `sources` hashes the workspace's own files, stylesheets
included, without its upstream packages. App files that a fixture bundles are
inputs of their own, with `pnpm-lock.yaml` for the packages they resolve.

| Suite | Hashes | Why it stays broad, if it does |
| --- | --- | --- |
| Auth cookie flow | Wiki auth routes, the packages they import and the four Schema modules they bundle | |
| Auth DPoP | Wiki auth routes, the Workshop platform modules its fixtures serve, the packages they load, and UI scripts plus the one stylesheet they import | |
| Workshop runtime | The Scripts Workshop loaders, the viewport fixture, Workshop stylesheets and the packages they load | |
| Workshop composition | Its fixtures, Workshop stylesheets and the packages they load | |
| Wiki fixtures | Wiki sources without its upstream chain, Workshop stylesheets and the packages they load | |
| Wiki pages, Wiki routing | Wiki transit and stylesheets and the development launcher | Start independent Wiki servers |
| Wiki layout | The same Wiki inputs plus Workshop stylesheets and the packages its fixtures add | Compares the Wiki with a bundled Workshop fixture |
| Wiki cross-zone, Workshop Cloudflare preview | Wiki, Scripts and Workshop transit and stylesheets | Build the whole Workshop Worker |

Workshop's `globals.css` asks Tailwind to scan the Workshop app and ten
packages for class names. A suite hashes the scanned packages it loads but not
every scanned file. A change elsewhere alters its stylesheet only by adding a
class its markup doesn't use, or by removing the last use of one it does.

Verification's `test:repo-imports` bundles each suite's specs and fixtures,
and the Auth fixtures' own bundles, and fails when a module they reach is
missing from the suite's Turbo hash. Add the workspace's `sources`, or the app
file, that it names. It hashes every source those bundles can reach, so
`test:repo-tasks`, which reads only manifests and Turbo configuration, checks
which suites a Script Review, Workshop, Wiki, auth, stylesheet, fixture or
toolchain change selects.

Replaying the changed paths of four December 13 PRs on the narrowed graph
(append a newline to each file, commit, then run `turbo query affected` between
the two commits) skips these Full jobs. Tests and runner seconds come from
each PR's Check run. The complete plan at that revision scheduled 29 executable targets.

| PR | Change | No longer selected | Tests skipped | Full runner seconds skipped |
| --- | --- | --- | ---: | ---: |
| [#1121](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49121922173) | Script Review | Auth DPoP, Workshop runtime | 78 of 211 | 332 of 1,135 |
| [#1105](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49089485942) | Registry | Workshop runtime | 44 of 446 | 182 of 1,797 |
| [#1106](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49090289067) | Editor server, Effect Kit | none: Effect Kit reaches every suite | 0 | 0 |
| [#1107](https://github.com/1zumIQ/abyss-of-the-dao/actions/runs/49091106548) | Authoring UI | Auth DPoP, Workshop runtime, Workshop composition | 132 of 273 | 572 of 1,284 |

### Files that only some tasks load

[#1173](https://github.com/1zumIQ/abyss-of-the-dao/issues/1173) took files
out of the `transit` and `sources` of the workspace that owns them when only
a few tasks load them. Each task that does load one names it, as an input or
as a dependency on the owning workspace's `sources` or `testing`.

| Files | Who hashes them |
| --- | --- |
| Test helpers: `testing/**`, `src/**/testing/**`, `src/**/*-testing.ts`, `src/testing-*.ts` | The workspace's `testing` task. Lint, typecheck, unit, probe and Workshop workflow tasks depend on `^testing`; a browser suite that bundles a helper depends on that workspace's `testing` |
| Config's `testing/**`, `postcss.mjs`, `tsconfig/next.json` and `tsconfig/cloudflare-runtime.d.ts` | Root lint and typecheck name `tsconfig/base.json` and the Vitest helpers; Next apps name `next.json`, their builds `postcss.mjs`, their checks the runtime declarations |
| Config's `development-ports.ts` and `local-environment.ts` | The development launchers, the App Vite configurations and Workshop environment tooling, and the tests that load them |
| Provisioning, release, firewall, CDN, credential and migration commands | Their own workspace's lint, typecheck and unit tests. Static checks that reach App Manifest or Cloudflare WAF depend on their `sources`; Operations CLI names the CLI credential modules |
| Database `tooling/**` and `drizzle.config.ts` | Database's `testing` task and the `db:*` tasks that list them; Workshop builds name `deployment-compatibility.ts` |
| Data's pinyin dictionary | Data's build and unit tests, and the Scripts and Data Operations unit tests that run the catalog builder |
| UI `components.json` | Nothing: only the shadcn generator reads it |

Data's build runs one integration suite, so it hashes that suite, the modules
it loads and the datasets it reads instead of every unit test.

Verification's `test:repo-imports` follows the imports of every shared
`transit`, lint, typecheck and unit task, and fails when one reaches a
repository module its hash leaves out. Name the file it reports, or depend on
the owning workspace's `sources` or `testing`.

Some broad edges stay because a task loads the file. Wiki and Workshop Vite
configurations load the module-boundary plugins, so `import-graph.ts` keys
their builds. The native typed-lint smoke reads each typed program, and Data's
build runs Vitest with the shared reporter.
