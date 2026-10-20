# ADR: Run `pnpm check` on pull requests to dev-cf

> Status: Implemented locally. Date: 2026-10-20.
>
> Amends [Retire automatic GitHub Quality in favor of a local push gate](./2026-07-27-secretless-ci-quality-gate.md). Current owner: [project structure](../architecture/project-structure.md#12-verification-and-invariants).

## Context

The local gates check the branch that is pushed: pre-commit runs `pnpm check:affected` and pre-push runs `pnpm verify:local`. Neither checks the merge of a pull request into a `dev-cf` that has moved since the push, a push made without hooks, or a change made on GitHub. GitHub also showed no result that branch protection could require. Workers Builds runs typecheck, lint and the Cloudflare build for each Worker's dependency closure, but no tests and no module-boundary validation.

The earlier GitHub Quality workflow failed on shared runners because Workshop lint and typecheck exhausted the heap. A first run of this workflow on the 2-vCPU, 7 GB hosted runner for private repositories needed static tasks serialized and a raised heap limit, and still took 12 minutes for static tasks and more than 30 for the unit suites. The repository now has a self-hosted Linux runner with 20 cores and 48 GB of RAM. The largest uncached task, Workshop `lint`, peaks at about 4.1 GB RSS, so the root `check` defaults fit it without overrides.

## Decision

1. `.github/workflows/check.yml` runs `pnpm check` on pull requests to `dev-cf` and on manual dispatch. A newer push to the same pull request cancels the run in progress.
2. The job runs on the self-hosted runner (`self-hosted`, `Linux`, `X64`) with the root `check` concurrency and Node.js heap defaults. Turbo streams task output so long suites show progress, and the job times out after 30 minutes.
3. Node.js and pnpm come from `devEngines.runtime` and `packageManager` through `pnpm/setup`. The solver toolchain comes from its `rust-toolchain.toml`. The workflow restates no version. Actions are pinned to commit SHAs.
4. The checkout fetches full history (about 80 MB), because the Catalog Data build that `check` validates derives `generatedAt` from each source file's last commit. The pnpm store, the Turbo cache and the Cargo registry plus solver build are cached. The workflow needs no secrets and has read-only repository permission.
5. Pre-commit and pre-push are unchanged. Database, WASM drift, browser, build and Vercel verification remain in `pnpm verify:local`. Making the check required is a separate branch-protection setting.

## Consequences

Each pull request gets a check of its merge result into `dev-cf` that GitHub can display and require. Checks depend on the self-hosted runner being online; while it is offline, runs queue rather than fail. Pull-request caches start cold, because GitHub shares caches from the base branch only and nothing runs on `dev-cf` pushes.
