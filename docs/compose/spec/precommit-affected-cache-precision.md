---
feature: precommit-affected-cache-precision
status: delivered
updated: 2026-08-23
branch: preview-cf
base: 2549efc71fc6954a1ecda692dc45f079fcd8aecc
affected_base: dev-cf
commits:
  - 202415e3e
  - 580c9fe81
  - 889e19892
  - 52d1a1311
  - f43d7a206
  - 6ef8488df
  - 92951dd83
---

# Pre-commit Affected Cache Precision

## Report

### Outcome

The local pre-commit gate now compares against `dev-cf`, selects affected
Turbo tasks from task-owned inputs, suppresses replayed cache-hit logs, and
lets Workshop ordinary unit tests use Vitest's changed-file graph. Resolver,
Workflow, and Cloudflare Workers verification remain independently cacheable.
The public full gates and Workshop's aggregate `test` command are unchanged.

Workshop Workflow and Workers share a conservative `test:runtime-inputs`
ownership task. It hashes the package's runtime surface while excluding only
presentation-only pages, layouts, UI modules, styles, and generated Rust
targets. This keeps the two integration suites synchronized without duplicated
input lists and ensures shared runtime modules invalidate both consumers.

### Delivery journey

- The original checkout compared Turbo against its implicit `main` default.
  Because this branch is delivered from `dev-cf`, even small changes made the
  root Turbo configuration look affected and selected the repository-wide
  graph.
- The first implementation split the aggregate Workshop test command and
  moved repository-global cache inputs onto their actual consumers. Verification
  found that workspace `env` arrays replace, rather than extend, inherited
  arrays, so shared build environment inputs were made explicit in every app
  override.
- Independent review then found two fail-open precision gaps: hand-maintained
  Workflow/Workers allowlists omitted transitive runtime imports, and relative
  Vitest force-rerun paths did not match this hidden `.worktrees` checkout.
  The final design replaced duplicated allowlists with one conservative shared
  runtime ownership task and resolves force-rerun boundaries from the Workshop
  config directory.
- A follow-up precision review showed that replacing directory allowlists with
  individual setup filenames would merely trade false positives for a brittle
  maintenance contract. The delivered structure instead gives global setup
  dependencies stable `testing/setup/**` ownership directories. Adding or
  renaming setup implementation files no longer requires duplicating their
  names in `vitest.config.ts`.
- During delivery, `dev-cf` advanced to `16b00370c` and absorbed the first
  three implementation commits. The final follow-up range reviewed against the
  live baseline is `16b00370c...92951dd83`; the complete implementation commits
  are recorded in this document's frontmatter.

### Verification evidence

- A presentation-only `WorkshopHelpHint.tsx` probe selected Workshop lint,
  typecheck, and `test:affected`, but excluded Resolver, Workflow, Workers, and
  the shared runtime-input task.
- An `observability/index.ts` runtime probe selected both Workflow and Workers
  through `test:runtime-inputs`, proving transitive runtime invalidation.
- A shared `packages/config/testing` probe made
  `vitest list --changed HEAD --filesOnly` return all 507 Workshop unit test
  files, proving configuration/setup changes fail safe to the full unit suite.
- A Workflow-only `publication-workflow-fixture.ts` probe returned zero
  ordinary unit files while Turbo selected `test:runtime-inputs`, Workflow, and
  Workers. The matching shared setup-directory probe still returned all 507
  ordinary unit files.
- Repeating the Resolver task with identical inputs produced the same Turbo
  hash and a local cache hit.
- A missing affected baseline failed closed with Git's unresolved-reference
  error.
- The implementation commit hook passed 18/18 affected tasks, 507 Workshop
  unit files / 3888 tests, and module-boundary validation for 3457 production
  sources.
- The final `pnpm check` passed 43/43 tasks, including all repository lint and
  typecheck tasks, Workshop Resolver/unit/Workflow/Workers suites, Wiki tests,
  and module-boundary validation. It completed in 2m56s with 23 cache hits.

### Independent review

The exact final implementation range `16b00370c...92951dd83` received an
independent read-only review after the ownership-directory refactor. The
review found no actionable critical, major, or minor issue. It separately
confirmed the stable public config export, Wiki and Workshop setup resolution,
hidden-worktree glob matching, Workflow/Workers transitive invalidation, and
the 507-versus-0 probe results above.


## [S1] Problem

Husky `pre-commit` delegates to `pnpm check:affected`, but the current command
does not declare an SCM base. Turbo 2.10.5 therefore compares against its
default `main`, while this delivery line is based on `dev-cf`. In the current
checkout that makes `turbo.json` appear globally changed and expands a small
Workshop-only diff to every workspace and every `typecheck`/`lint`/`test`
task. Cached tasks then replay their full historical logs, which makes cache
hits look like fresh full-suite execution.

Even with the correct `dev-cf` base, a Workshop change selects one aggregate
`test` task. That task serially runs Resolver Rust tests, 507 ordinary Vitest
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
  `check:affected`. Solver owns its precise Rust source inputs. Workflow and
  Workers depend on one commandless `test:runtime-inputs` ownership task that
  conservatively hashes Workshop runtime code while excluding presentation-only
  UI, route shells, styles, and generated Rust targets. They remain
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

- [x] T1: Pin the pre-commit Turbo comparison to `dev-cf` and use
  `--output-logs=new-only` while preserving root and module-boundary checks —
  acceptance: the command fails closed without the ref; cache hits no longer
  replay historical suite output (covers: S2.1, S2.4)
- [x] T2: Replace broad global file/environment hashing with task-owned inputs
  and enable task-level affected selection — acceptance: Turbo config validates;
  dry-run hash inputs show ESLint-only inputs absent from typecheck/test and
  build-only environment variables absent from lint/typecheck/test (covers:
  S2.2)
- [x] T3: Add the `test:affected` transit task and Workshop's uncached Vitest
  changed-file override — acceptance: a representative Workshop UI-only change
  runs related unit tests but not the 507-file full suite, while another
  affected workspace still runs its existing full test task (covers: S2.3)
- [x] T4: Register Resolver, Workflow, and Workers as independent cacheable
  Workshop tasks with owning inputs — acceptance: UI-only dry run excludes all
  three; a Solver-only change selects Resolver; Workflow/Workers fixture changes
  select their owning suite; an identical cacheable suite rerun hits local cache
  (covers: S2.2, S2.3)
- [x] T5: Preserve complete gates and document the command contract —
  acceptance: focused config tests, `pnpm check:affected`, and a fresh full
  `pnpm check` pass; architecture documentation matches the emitted Turbo graph
  and public `pnpm test` behavior (covers: S2.1-S2.4; depends: T1-T4)
