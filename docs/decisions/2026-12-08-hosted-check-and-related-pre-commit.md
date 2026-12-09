# ADR: Run Check on GitHub-hosted runners and narrow the pre-commit suites

> Status: Implemented. Date: 2026-12-08.
>
> Amends [Run `pnpm check` on pull requests to dev-cf](./2026-10-20-github-check-workflow.md): the runner, cache and job layout below replace its items 2–4, and pre-commit no longer runs `check:affected`. Current owner: [project structure](../architecture/project-structure.md#12-verification-and-invariants).

## Context

Check ran on one self-hosted runner, one job at a time. Several sessions push pull requests at once, so runs queued behind each other: on 2026-12-08 four runs waited while one took four minutes.

The earlier hosted attempt failed for two reasons that no longer hold in the same form. Type-aware ESLint needed more heap than a small runner allows; lint has since moved to Oxlint and tsgolint, and the largest static tasks now pass under a 2 GB Node.js heap (Workshop `lint` peaks at 2.6 GB RSS in its largest process, Wiki `lint` at 1.5 GB). The other reason stands: a private repository's hosted runner has 2 cores and 8 GB, and one such runner needs more than half an hour for every suite. A personal account cannot use larger runners.

Locally, the hooks' fixed cost is already small. With every task cached, `check:affected` takes 4 s and `verify:local` 17 s. What a commit pays for is recomputation: a one-file change to Workshop reran its whole suite (65–110 s) and Verification's repository suites (about 50 s), because Turbo caches a suite per workspace. One profile of every suite showed 114 of 1,552 test files taking 78% of the time.

## Decision

1. Check runs on `ubuntu-24.04` hosted runners. A planning job restores the Turbo cache and runs `pnpm check:ci plan`, which asks Turbo's dry run which `pnpm check` tasks miss that cache. `tooling/verification/ci-plan/plan.ts` weighs the missed tasks and splits them, heaviest first into the lightest job, over as many jobs as keep each near the target weight, at most twelve. A task weighs the seconds it last took on a hosted runner: each job records them beside the cache entries it saves, from the durations Turbo stores, and the next plan reads them. `weights.json` covers a task no restored cache has timed. When one job suffices, the planning job runs the tasks itself, so a cached or small run is a single job. Otherwise matrix jobs run the shards and the planning job only plans, since a matrix waits for the job it needs to end.
2. The plan decides how long the check takes, never what it checks. Every missed task is in exactly one shard, whatever the weights say; an unmeasured task weighs the median. Property tests in `tooling/verification/tests/ci-plan.test.ts` hold the plan to that. `pnpm check:ci weights` refreshes `weights.json` from a checkout whose cache is warm.
3. The Turbo cache moves through `actions/cache`. The planning job saves a base entry that holds exactly the entries of the checkout's current tasks. A matrix job saves only what it added, under its shard's key. The setup action restores the base entry and then each shard's latest entry, so the next run merges a fanned-out run's results and its base entry contains them. A job saves nothing when it has nothing new. The entries are logs: about 150 KB for every task.
4. The workflow also runs on pushes to `dev-cf`. A pull request can restore only its own entries and those of its base branch, so the run on `dev-cf` is what the next pull requests start from.
5. The pnpm store and Cargo caches are keyed by their lockfiles and saved once per lockfile. The Rust toolchain is installed only in the job whose shard runs the solver test. The workflow still needs no secrets. The Turbo remote cache stays for Workers Builds alone ([Workers Builds remote cache](../operations/workers-build-cache.md)).
6. Pre-commit runs `pnpm check:related`. Its static stage is `check:affected`'s. Its test stage runs, for each selected Vitest suite, `vitest related` on the changed files: the test files whose imports reach a changed file. Turbo still runs a suite whole when the change includes something the import graph cannot see: a file of the suite's own workspace that is not a module, such as a fixture, a migration, a snapshot or its configuration, or a file outside the workspace that the task's declared inputs name. Tasks that are not a plain `vitest run` go through Turbo as before, as do the tasks a related suite depends on. Verification's repository suites run in the hook only when Verification itself changed. A change the workspace filter cannot follow, such as a root configuration file, gets the whole of `check:affected`.
7. `pnpm check:affected` remains for a complete local check of a branch. Pre-push `verify:local` and Check both run every affected suite whole, so nothing a related run skips reaches `dev-cf` unchecked.
8. Both gates widen to every workspace only for a file in some skipped task's cache key or in every task's: the root manifests, the lockfile, `turbo.json` and Turbo's global inputs. A changed file outside the workspaces that no task hashes, such as documentation, used to widen the gate too; a commit of code with its documentation then missed the narrowed path.
9. The gates compare with the newest trunk commit the branch contains: the merge base with the local `dev-cf` or with `origin/dev-cf`, whichever descends from the other. A linked worktree's local `dev-cf` usually trails the remote branch it was cut from, which made the gate treat trunk's own changes as the branch's.

## Consequences

Check no longer depends on one machine being online, and concurrent pull requests no longer queue. A single run is not faster than the 20-core runner: a fully uncached run is twelve jobs of about five minutes each after a two-minute planning job, instead of one job of about four. Runs whose tasks are mostly cached take one job. GitHub bills hosted minutes for a private repository, rounding each job up to a minute.

A commit no longer proves that every suite of the changed workspaces passes; the push does. A related run cannot see a test that reads a changed module from disk instead of importing it. Those cases wait for the pre-push gate.

## Evidence

Measured on the local 18-core machine on 2026-12-08, at `547909965`.

| Scenario | Time |
| --- | --- |
| `check:affected`, every task cached | 4 s |
| `verify:local`, every task cached | 17 s |
| Unit stage of `pnpm check`, uncached | 178 s |
| Workshop `test:unit`, whole | 65–110 s |
| Related tests of one Workshop module (7 files, 126 tests) | 5 s |
| Related tests of one Domain module across 24 dependent suites (38 files, 824 tests) | 32 s, plus two tasks through Turbo |

The first hosted run, of pull request 931 with nothing cached, planned in 110 s (61 s of it setup) and ran eight shards. A shard's setup took 56–85 s. The shards carried equal weights measured on the local machine and ran for 159 s to more than 586 s, so local durations predict hosted ones poorly; about 3,400 s in all. The plan therefore reads the durations of the hosted cache, and `checkPlanLimits` allows twelve shards at a target of 240 s.

That run also failed one suite the self-hosted runner had passed from its cache: `eslint-isolate-state.test.ts` rewrites one file between cases, and under `CI=true` typescript-eslint infers a single run and keeps the first case's program. The suite now disallows that inference.
