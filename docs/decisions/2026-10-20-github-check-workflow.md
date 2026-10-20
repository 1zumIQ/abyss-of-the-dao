# ADR: Run `pnpm check` on pull requests to dev-cf

> Status: Implemented locally. Date: 2026-10-20.
>
> Amends [Retire automatic GitHub Quality in favor of a local push gate](./2026-07-27-secretless-ci-quality-gate.md). Current owner: [project structure](../architecture/project-structure.md#12-verification-and-invariants).

## Context

The local gates check the branch that is pushed: pre-commit runs `pnpm check:affected` and pre-push runs `pnpm verify:local`. Neither checks the merge of a pull request into a `dev-cf` that has moved since the push, a push made without hooks, or a change made on GitHub. GitHub also showed no result that branch protection could require. Workers Builds runs typecheck, lint and the Cloudflare build for each Worker's dependency closure, but no tests and no module-boundary validation.

The earlier GitHub Quality workflow failed on shared runners because Workshop lint and typecheck exhausted the heap. The repository is private, so its hosted runner has 2 vCPUs and 7 GB of RAM, and V8 sets the default heap limit to about a quarter of that. Uncached measurements of each `pnpm check` task, one at a time, on 2026-10-20:

| Task | Peak RSS |
| --- | --- |
| Workshop `lint` | 4.06 GB |
| Wiki `lint` | 3.12 GB |
| Verification `test:unit` | 2.32 GB |
| Workshop `test:unit` (per fork) | 2.27 GB |
| Scripts `lint` | 1.94 GB |
| Every other task | under 1.8 GB |

The root `check` ran static tasks at `--concurrency=100%`, two at a time on this runner, so the two large lints alone could need about 7.2 GB.

## Decision

1. `.github/workflows/check.yml` runs `pnpm check` on pull requests to `dev-cf` and on manual dispatch. A newer push to the same pull request cancels the run in progress.
2. Root `check` reads `DAOYUAN_CHECK_CONCURRENCY` for its static Turbo tasks and defaults to `100%`, so local runs are unchanged. The workflow sets it to `1`. The unit suites already run one Turbo task at a time, and the vitest worker budgets resolve to a single fork on two vCPUs.
3. The workflow raises the heap limit with `NODE_OPTIONS=--max-old-space-size=4096`, which Turbo passes to every task. Only one large process runs at a time, so the largest peak plus the runner and OS stays within 7 GB.
4. Node.js and pnpm come from `devEngines.runtime` and `packageManager` through `pnpm/setup`. The solver toolchain comes from its `rust-toolchain.toml`. The workflow restates no version. Actions are pinned to commit SHAs.
5. The checkout fetches full history (about 80 MB), because the Catalog Data build that `check` validates derives `generatedAt` from each source file's last commit. The pnpm store, the Turbo cache and the Cargo registry plus solver build are cached. The workflow needs no secrets and has read-only repository permission.
6. Pre-commit and pre-push are unchanged. Database, WASM drift, browser, build and Vercel verification remain in `pnpm verify:local`. Making the check required is a separate branch-protection setting.

## Consequences

Each pull request gets a check of its merge result into `dev-cf` that GitHub can display and require. Static tasks take longer in CI because they run one after another. If a task's peak memory grows past what fits under the 4 GB heap limit, the job fails with a heap error rather than silently degrading; re-measure the tasks before raising the limit or the concurrency. Pull-request caches start cold, because GitHub shares caches from the base branch only and nothing runs on `dev-cf` pushes.
