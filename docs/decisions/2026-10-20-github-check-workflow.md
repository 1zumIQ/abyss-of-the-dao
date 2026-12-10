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

Items 2–5 described the self-hosted runner, its caches and the local hooks; [Run Check on GitHub-hosted runners and narrow the pre-commit suites](./2026-12-08-hosted-check-and-related-pre-commit.md) replaces them.

6. `check` and `check:affected` keep two Turbo runs: static tasks at `--concurrency=100%`, then the test tasks at `--concurrency=8`. `check` names them `check:static` and `check:test`. Typecheck, lint and test tasks depend on a no-op `transit` task (`dependsOn: ["^transit"]`) instead of `^typecheck` or `^lint`, so upstream sources still reach every cache key but no task waits for an upstream task to run. `transit` hashes everything but upstream test files, fixtures and Vitest configuration, which no dependent loads. Workshop, Wiki, Scripts and Catalog Data take their Vitest `maxWorkers` from `@daoyuan/config/testing/vitest-budget`: a third of the cores locally, where up to three checks can share a machine, and half under `CI=true`. Testing Library queries wait up to 4 seconds instead of 1. The verification suite inspects repository-wide manifests, hooks, Turbo and Vercel configuration and app sources, so its `test:unit` inputs name every tracked workspace file and root configuration, excluding build output.

## Consequences

Each pull request gets a check of its merge result into `dev-cf` that GitHub can display and require.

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

Pull request #187 got no run after it was retargeted from a stacked base to `dev-cf`: its last push came before the retarget, and the default `pull_request` types ignore `edited`.
