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
A separate four-core job runs the performance project with one browser
worker and tracing disabled to avoid competing with the frame capture.
The performance job skips cache reads so each run records fresh measurements.
The frame and long-task budgets are the same as local acceptance. To
reproduce the isolated measurement on an idle machine, run the same three
tests without the functional project, cached results or tracing.

```bash
DAOYUAN_E2E_LOCAL_WORKSHOP=true pnpm exec turbo run test:wiki-apps \
  --filter=@daoyuan/e2e --cache=local:w --output-logs=new-only -- \
  --no-deps --workers=1 --grep @performance-budget --trace off
```

Keep first-attempt failures separate from successful retries when comparing
machines. Use `pnpm verify:local` for the complete local release gate.

## Remote cache

The [cache Worker](../../tooling/turbo-cache/README.md) serves signed Turbo
artifacts from the existing private R2 bucket for seven days. Only the pnpm
store and Cargo use Actions cache archives. A missing remote or a miss
requires task execution. Do not ignore failed task exits.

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
