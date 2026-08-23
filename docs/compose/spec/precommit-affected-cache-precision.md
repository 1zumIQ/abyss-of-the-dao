---
feature: precommit-affected-cache-precision
status: in-progress
updated: 2026-08-23
branch: preview-cf
base: 2549efc71fc6954a1ecda692dc45f079fcd8aecc
affected_base: dev-cf
commits:
---

# Pre-commit Affected Cache Precision

## Report


## [S1] Problem

Husky `pre-commit` delegates to `pnpm check:affected`, but the current command
does not declare an SCM base. Turbo 2.10.5 therefore compares against its
default `main`, while this delivery line is based on `dev-cf`. In the current
checkout that makes `turbo.json` appear globally changed and expands a small
Workshop-only diff to every workspace and every `typecheck`/`lint`/`test`
task. Cached tasks then replay their full historical logs, which makes cache
hits look like fresh full-suite execution.

Even with the correct `dev-cf` base, a Workshop change selects one aggregate
`test` task. That task serially runs Resolver Rust tests, 504 ordinary Vitest
files, Local World Workflow integration tests, and Cloudflare Workers tests.
Turbo can only cache or miss that aggregate as one unit, and Vitest cannot use
its changed-file dependency graph because the aggregate always invokes a full
unit run.

The existing explicit `globalDependencies` and `globalEnv` also hash lint,
TypeScript, test, build, and release concerns together. For example, ESLint
configuration and `SOURCE_DATE_EPOCH` invalidate tasks that do not consume
them. This is broader than the actual task contracts and obscures why a cache
miss occurred.

## [S2] Design

### [S2.1] One explicit local affected baseline

- `check:affected` sets `TURBO_SCM_BASE=dev-cf` for the complete Turbo affected
  invocation. The same environment value is available to the Workshop
  affected unit task, so Turbo package selection and Vitest source selection
  use one comparison reference.
- The Turbo invocation uses `--output-logs=new-only`: cache misses retain full
  actionable output, while hits show their hashes without replaying old test
  logs.
- `check:root` remains before Turbo and the full, uncached
  `validate:module-boundaries` remains after it. The optimization must not
  filter either repository-level contract.
- Full `pnpm test`, `pnpm check`, and `pnpm verify:local` keep their existing
  full-suite semantics. Provider, deployment, release, and remote operations
  remain untouched.

### [S2.2] Task-owned hash inputs

- Enable Turbo 2.10.5's `affectedUsingTaskInputs` future flag so `--affected`
  can select individual tasks inside a changed workspace instead of treating
  every task in that workspace as affected.
- Remove the repository-wide `globalDependencies`/`globalEnv` bucket. Declare
  root ESLint, TypeScript, shared test setup, and environment inputs on the
  consuming `lint`, `typecheck`, `test`, and build tasks. Keep
  `$TURBO_DEFAULT$` so package source, manifests, lockfile dependency closure,
  and upstream task hashes remain authoritative.
- Preserve conservative hashing: an input is narrowed only when its consumer
  is explicit. Package manifests, the root lockfile, shared Vitest setup, and
  relevant task configs continue to invalidate their owning tests.
- The root package's existing internal verification dependency closure is not
  restructured in this delivery. Moving `e2e/` into a synthetic workspace
  would contradict the documented root verification unit and is not required
  to fix Workshop-local commits.

### [S2.3] Workshop affected-test composition

- Add a Turbo `test:affected` transit task. For ordinary workspaces it depends
  on their existing full `test`, preserving current coverage without adding
  duplicate package scripts.
- Workshop overrides that task with a real `test:affected` package command
  that runs its ordinary Vitest config with `--changed "$TURBO_SCM_BASE"`.
  Vitest 4 includes committed branch changes, staged files, unstaged files,
  and untracked files, and automatically expands package/config/setup-file
  changes to the whole unit suite through `forceRerunTriggers`.
- The SCM-sensitive Workshop `test:affected` task is deliberately uncached:
  its result depends on the moving `dev-cf` ref and Git worktree state, neither
  of which belongs in a stable Turbo artifact key. Full `test` remains
  cacheable.
- Request the existing `test:resolver-wasm`, `test:workflow`, and
  `test:workflow:cloudflare` commands as independent Turbo tasks during
  `check:affected`. Workshop-owned `turbo.json` inputs select them only for
  Solver, Workflow, or Cloudflare Worker/config changes. They remain
  independently cacheable and run in parallel after required upstream
  typechecks rather than being serialized behind the unit suite.
- Keep Workshop's public `pnpm test` aggregate unchanged so direct workspace
  use and the repository's full gates still execute Resolver, unit, Workflow,
  and Workers suites in the documented order.

### [S2.4] Documentation and failure behavior

- Update the architecture source of truth to distinguish the fast local
  `check:affected` composition from the unchanged full `pnpm check` gate.
- Any failure in a selected unit, Resolver, Workflow, Workers, typecheck, lint,
  root verification, or module-boundary task fails the hook. No fallback turns
  a failed or unavailable `dev-cf` ref into a broader or silently successful
  run; a missing baseline fails closed with Turbo/Vitest's Git error.

## [S3] Out of Scope

- Moving the root `e2e/` verification unit or removing root internal workspace
  dependencies solely to shrink Turbo's root-internal-dependency global hash.
- Remote cache login, cache eviction policy, cache directory cleanup, or CI
  configuration.
- Replacing affected tests with an assertion-count threshold or weakening the
  full `pnpm check` / pre-push `pnpm verify:local` gates.
- Changing product runtime, public URLs/APIs, persisted data, provider state,
  deployments, Git remotes, or `dev-cf` itself.

## Tasks

- [ ] T1: Pin the pre-commit Turbo comparison to `dev-cf` and use
  `--output-logs=new-only` while preserving root and module-boundary checks —
  acceptance: the command fails closed without the ref; cache hits no longer
  replay historical suite output (covers: S2.1, S2.4)
- [ ] T2: Replace broad global file/environment hashing with task-owned inputs
  and enable task-level affected selection — acceptance: Turbo config validates;
  dry-run hash inputs show ESLint-only inputs absent from typecheck/test and
  build-only environment variables absent from lint/typecheck/test (covers:
  S2.2)
- [ ] T3: Add the `test:affected` transit task and Workshop's uncached Vitest
  changed-file override — acceptance: a representative Workshop UI-only change
  runs related unit tests but not the 504-file full suite, while another
  affected workspace still runs its existing full test task (covers: S2.3)
- [ ] T4: Register Resolver, Workflow, and Workers as independent cacheable
  Workshop tasks with owning inputs — acceptance: UI-only dry run excludes all
  three; a Solver-only change selects Resolver; Workflow/Workers fixture changes
  select their owning suite; an identical cacheable suite rerun hits local cache
  (covers: S2.2, S2.3)
- [ ] T5: Preserve complete gates and document the command contract —
  acceptance: focused config tests, `pnpm check:affected`, and a fresh full
  `pnpm check` pass; architecture documentation matches the emitted Turbo graph
  and public `pnpm test` behavior (covers: S2.1-S2.4; depends: T1-T4)
