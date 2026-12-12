# Continuous integration

[Check](../../.github/workflows/check.yml) and
[Verify Merge](../../.github/workflows/verify-merge.yml) target `dev-cf`.
Review **Fast verification** and, on ready changes, **Full verification**.
The planning job alone can succeed while a shard fails.

| Event | Coverage |
| --- | --- |
| Draft PR | Static checks, affected unit suites and repository checks. The solver waits for review unless full verification is requested. |
| Ready PR | Cached static and test tasks, relevant DB lineage and generated WASM checks, parallel builds and browser suites. Marking a PR ready reruns the checks. |
| PR with the `run-full-e2e` label | Run the full matrix, DB and WASM even on drafts. |
| Push to `dev-cf` | Check the integrated revision and populate the shared cache. |
| Merge group | Check and full verification, including unconditional DB, WASM and production dependency audit. |
| Manual | Dispatch Check for the fast path or Verify Merge for full verification. Manual runs use read-only cache access. |

Draft and Ready are the two verification tiers for this personal private
repository. Marking a PR ready tests GitHub's proposed merge. New commits
rerun both tiers until the PR returns to draft. Before merging, check that
both aggregate jobs passed on the latest proposed merge. This review policy
replaces a native queue and cannot prevent a direct merge. The workflows
also accept `merge_group` for compatibility.

[Repository audits](../../.github/workflows/audit-nightly.yml) reports dependency,
duplication and unused-code results in the PR summary. The daily 08:23 UTC
and manual runs fail on command errors. Subscribe to GitHub Actions failure
notifications. Duplicate counts follow the repository's advisory jscpd policy.
Reproduce with `pnpm audit:prod`, `pnpm audit:duplicates` and `pnpm validate:unused`.

## CI runs on Jog

Use one [Jog runner label](https://usejog.com/llms.txt) per job. The standard
`jog` runner matches the previous private Ubuntu 24.04 machine with two CPUs
and 8 GB RAM. Other standard sizes are `jog-4vcpu`, `jog-8vcpu`,
`jog-16vcpu` and `jog-32vcpu`. Keep existing `jog-max`, `jog-max-4vcpu`,
`jog-max-8vcpu`, `jog-max-16vcpu` and `jog-max-32vcpu` labels. Max costs
twice the standard rate and requires explicit approval.

Keep jobs on Jog when debugging failures. Install missing tools in the job,
as the browser matrix does with Playwright. Keep check names stable. For a
job that waits three minutes, inspect [account status](https://usejog.com/account/1zumiq),
repository access and size limits. JOG-101 or JOG-102 requires account credit.
Confirm execution with the job API's `runner_name` beginning with `jog-`.

The existing `pnpm check` job asks Turbo for uncached tasks and runs one
shard itself or assigns up to twelve `pnpm check (shard N)` jobs. Update
the [weights](../../tooling/verification/ci-plan/weights.json) with
`pnpm check:ci weights` after a representative run. Wiki tests use a local
signed Workshop fixture in CI. Four `jog-4vcpu` shards cover ordinary mobile tests.
The local zones and Chromium exhausted 8 GB on a two-core runner.
The existing Wiki performance job checks the interaction, captured pixels
and sample validity of three cases on a local Preview bundle. Reproduce with
`pnpm test:perf:wiki`. The ordinary Registry suite checks reordering and
scrolling. Machine speed does not determine either result.

Use `pnpm verify:local` for the complete local release gate.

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

PRs compare the head and `dev-cf` base SHAs on the same Jog runner.
For local comparisons use `pnpm benchmark --base-dir /path/to/base` with
dependencies installed in both checkouts. Manual runs can supply a full
`base_sha`. Each compatible revision gets one warmup followed by at least
three measured rounds with alternating order. With no baseline, a baseline
without the harness or a different Playwright version, read the results as
absolute observations only. They cannot establish a regression.

Read the job summary and download the browser samples artifact within 14 days.
Locally see `.daoyuan/benchmarks/`. Each report identifies commits, build mode,
CPU, load, browser version, CPU throttle and warmup. Completed rounds preserve
raw observations. Compare the median, range and relative change. A zero
baseline has no percentage change. Do not infer device performance from
desktop Chromium or set a new gate from one runner.

## Remote cache

The [cache Worker](../../tooling/turbo-cache/README.md) serves signed Turbo
artifacts from the existing private R2 bucket for seven days. The pnpm store
and Cargo use separate Actions caches.

Only pull requests restore a small index of previously successful Check
tasks before planning. The [GitHub merge ref](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#restrictions-for-accessing-a-cache),
versioned key, platform, PR number and stored ref keep the index private to
one PR. After all selected checks succeed, Fast verification publishes one
immutable entry per changed plan. It contains only task IDs and exact Turbo
hashes of cacheable checks without outputs. No archives of Turbo files, logs
or credentials are published. Changed hashes run again. Turbo resolves build
dependencies. Missing or invalid entries yield no PR hits.

The planner summary separates Turbo hits from PR reuse and the tasks still
scheduled. A single shard runs inside the planner. Zero misses start no
shards. Shard logs count execution-time Turbo hits, including dependencies.
A pnpm store hit only avoids downloading dependencies. Pushes, merge groups,
manual runs and Workers Builds never consume PR results.

| Client | Access to `daoyuan-ci` |
| --- | --- |
| Trusted `dev-cf` pushes and merge groups | `TURBO_RW_TOKEN` in the `turbo-cache-write` GitHub environment, restricted to `dev-cf` and `gh-readonly-queue/dev-cf/*` |
| Wiki and Workshop Preview Builds | Read/write with the CI team signing key and the writer in encrypted trigger variables |
| PR and manual jobs | Repository `TURBO_RO_TOKEN` only |
| Workstations and Claude/Codex Cloud | Read-only token from the platform's private runtime configuration |

Set repository variables `TURBO_API=https://daoyuan-turbo-cache.manyuchiq.workers.dev`
and `TURBO_TEAM=daoyuan-ci`. Set `TURBO_REMOTE_CACHE_SIGNATURE_KEY` as a
secret for this team. Never reuse Production credentials. Read access covers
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
Compare standard four and eight CPU runners on the same cold inputs before
changing a size. Keep timings and actual runner names in the rollout issue.
