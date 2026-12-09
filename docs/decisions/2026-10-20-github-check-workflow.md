# ADR: Run `pnpm check` on pull requests to dev-cf

> Status: Implemented locally. Date: 2026-10-20.
>
> Runner amendment (2026-12-08): [Run Check on GitHub-hosted runners and narrow the pre-commit suites](./2026-12-08-hosted-check-and-related-pre-commit.md) replaces the self-hosted runner, its caches and the single job (items 2–4), and pre-commit now runs `check:related`.
>
> Amends [Retire automatic GitHub Quality in favor of a local push gate](./2026-07-27-secretless-ci-quality-gate.md). Current owner: [project structure](../architecture/project-structure.md#12-verification-and-invariants).

## Context

The local gates check the branch that is pushed: pre-commit runs `pnpm check:affected` and pre-push runs `pnpm verify:local`. Neither checks the merge of a pull request into a `dev-cf` that has moved since the push, a push made without hooks, or a change made on GitHub. GitHub also showed no result that branch protection could require. Workers Builds runs typecheck, lint and the Cloudflare build for each Worker's dependency closure, but no tests and no module-boundary validation.

The earlier GitHub Quality workflow failed on shared runners because Workshop lint and typecheck exhausted the heap. A first run of this workflow on the 2-vCPU, 7 GB hosted runner for private repositories needed static tasks serialized and a raised heap limit, and still took 12 minutes for static tasks and more than 30 for the unit suites. The repository now has a self-hosted Linux runner with 20 cores and 48 GB of RAM. The largest uncached task, Workshop `lint`, peaks at about 4.1 GB RSS, so the root `check` defaults fit it without overrides.

## Decision

1. `.github/workflows/check.yml` runs `pnpm check`'s two stages when a pull request to `dev-cf` is opened, pushed to, reopened or edited, and on manual dispatch. GitHub reports retargeting a pull request to `dev-cf` only as `edited`. That covers a stacked pull request retargeted by hand or after its base branch merges. Without `edited`, such a pull request gets no run until its next push. Title and description edits rerun the check as well, and unchanged tasks replay from the shared Turbo cache. The workflow does not limit `edited` to base changes with a job condition: the skipped run would still join the concurrency group and cancel the run in progress, and its skipped `pnpm check` result could replace a failed one. A newer push or edit to the same pull request cancels the run in progress.
2. The job runs on the self-hosted runner (`self-hosted`, `Linux`, `X64`) with the root `check` concurrency and Node.js heap defaults. GitHub's `CI=true` gives each heavy Vitest pool half of the runner's cores (item 6). Turbo streams task output so long suites show progress, and the job times out after 30 minutes.
3. Node.js and pnpm versions come from `devEngines.runtime` and `packageManager`. The workflow checks the installed versions in the persistent `PNPM_HOME` beside the checkout and reuses them when both match. Otherwise, `pnpm/setup` installs the declared versions there. A separate `pnpm install --frozen-lockfile --no-runtime --prefer-offline` runs on every job, including toolchain cache hits. The solver toolchain comes from its `rust-toolchain.toml`. The workflow restates no version. Actions are pinned to commit SHAs.
4. The checkout fetches full history (about 80 MB), because the Catalog Data build that `check` validates derives `generatedAt` from each source file's last commit. The workflow uses no dependency-store archive in `actions/cache`. `pnpm_config_store_dir` keeps package and runtime contents beside the checkout, outside `PNPM_HOME`: the pinned `pnpm/setup` deletes its destination before installing, so its default store would otherwise be deleted on every job. Checkout still cleans `node_modules`; installs relink local contents and download only missing packages. The Cargo registry stays in the runner's home directory between jobs. `TURBO_CACHE_DIR` also keeps the Turbo cache beside the workspace, where checkout's clean of ignored files does not reach it, and `turbo.json`'s `cacheMaxAge` (7 days) and `cacheMaxSize` (10 GB) evict it at the start of each run. The solver test reruns Cargo only on a Turbo cache miss. `CARGO_TARGET_DIR` keeps its native compilation artifacts beside the workspace too, so Cargo reuses them on those misses; the solver test task passes that location through Turbo's strict environment without adding it to the task hash. The reproducible WASM builder still selects `solver/target` explicitly. The workflow needs no secrets and has read-only repository permission.
5. Pre-commit still runs `check:affected`, and pre-push still runs `verify:local`. The native lint toolchain smoke is excluded from unit checks and CI; `verify:local` runs it last, serially after the other checks and tests. Database, WASM drift, browser, build and Vercel verification remain in `pnpm verify:local`. Making the check required is a separate branch-protection setting.
6. `check` and `check:affected` keep two Turbo runs: static tasks at `--concurrency=100%`, then the test tasks at `--concurrency=8`. `check` names them `check:static` and `check:test`. The workflow starts both at once: the runner gives one job every core, and each stage's tail leaves most of them idle (see Evidence). Typecheck, lint and test tasks depend on a no-op `transit` task (`dependsOn: ["^transit"]`) instead of `^typecheck` or `^lint`, so upstream sources still reach every cache key but no task waits for an upstream task to run. `transit` hashes everything but upstream test files, fixtures and Vitest configuration, which no dependent loads. Workshop, Wiki, Scripts and Catalog Data take their Vitest `maxWorkers` from `@daoyuan/config/testing/vitest-budget`: a third of the cores locally, where up to three checks can share a machine, and half under `CI=true`. Testing Library queries wait up to 4 seconds instead of 1. The verification suite inspects repository-wide manifests, hooks, Turbo and Vercel configuration and app sources, so its `test:unit` inputs name every tracked workspace file and root configuration, excluding build output.

## Consequences

Each pull request gets a check of its merge result into `dev-cf` that GitHub can display and require. Checks depend on the self-hosted runner being online; while it is offline, runs queue rather than fail.

All pull requests share one Turbo cache, so a pull request reuses every unchanged task from earlier runs. `actions/cache` had scoped caches to each pull request, but on a persistent runner it only moved files the runner already kept. In the first self-hosted run its steps took almost 3 minutes: 32 seconds to restore the 383 MB pnpm store and 80 seconds to save it again, which `pnpm/setup` does after every run because its key includes the run, 57 seconds to save the Cargo directories and 4 seconds for the Turbo cache. Any job on this runner can already change its home directory, pnpm store and toolchains, so the shared Turbo cache adds no new trust boundary. The runner must keep serving only this private repository's collaborators.

## Evidence

Test tasks used to run one at a time because concurrent runs failed. Running the test stage of three worktrees at once with every task concurrent reproduced it: all three runs failed. The failures were CPU starvation against tight timeouts, not shared state. Tests use port 0, `mkdtemp` directories and in-memory PGlite, and Catalog Data builds into a per-run temporary root.

- Testing Library's 1-second `findBy*` and `waitFor` limit expired while a jsdom render or a lazy chunk was still loading. Workshop's `WorkshopPreviewProvider` retry cases and the notification center failed this way, and later cases in the same file then failed on the first one's leftovers.
- Subprocess and esbuild tests exceeded Vitest's 5-second default: the optional Vercel gate, which starts `tsx` for each case, and the Scripts source-map build. They now have explicit timeouts, like the other build tests in their files.
- The notification center's deadline test passed only when an earlier test had already loaded the lazy surface. It now loads the surface on real timers before faking the clock.
- Light suites have no worker cap and each forks up to one worker per core. With the longer limits, three test stages that each started every task at once still failed the notification center's 5-second test timeout. Four concurrent test tasks keep the four heavy pools busy and queue the light suites; the same three stages then passed.

Measurements on a local 18-core (6 performance, 12 efficiency), 48 GB machine, uncached (`TURBO_FORCE=true`). Peak RSS is the sum over one check's process tree.

| Scenario | Before | After |
| --- | --- | --- |
| `pnpm check` | 262 s (static 61 s, tests 200 s), 11.1 GB | 149–158 s in three runs (static 49–51 s, tests 98–106 s), 15.8–16.7 GB |
| Two `pnpm check` runs at once from separate worktrees | 321–323 s each, 10.0–10.8 GB each | 212–235 s each in two pairs, 12.9–15.1 GB each; free memory stayed above 60% |
| Three test stages at once, from separate worktrees | Every task at once: 440–471 s, all three failed | 246–251 s, all three passed |

Forced, the old test stage also re-ran 15 upstream `typecheck` tasks one at a time (32 s), because test tasks depended on `^typecheck`.

Workshop `test:unit` alone takes 113 s with 6 workers (9.1 GB), 74 s with 12 (12.3 GB) and 67 s with 17 (14.0 GB). Workshop's pool dominates memory; Wiki, Scripts, Catalog Data and the verification suite each peak at 2.5–3.3 GB with 6 workers. A single check's test stage takes 95–99 s at a Turbo concurrency of 4, 8 or 100%, with a 17–19 GB peak, so the cap of 4 costs a single check little.

On the CI runner before this change, static tasks took 4 minutes 33 seconds, with Workshop `lint` waiting for the `^lint` chain to reach it. The serialized test stage took about 9.5 minutes, 273 seconds of it Workshop `test:unit` on 7 of the 20 cores. The first run after this change took 10 minutes 30 seconds: 22 seconds of install, 3 minutes 56 seconds of static tasks and 5 minutes 32 seconds of tests, all uncached. For the last 2.5 minutes of the test stage, Workshop `test:unit` ran alone on 10 of the 20 cores.

Running the two stages side by side, uncached under `CI=true` on the local machine, took 137–141 s in two runs against 186 s for `pnpm check`; all passed.

Pull request #187 got no run after it was retargeted from a stacked base to `dev-cf`: its last push came before the retarget, and the default `pull_request` types ignore `edited`.
