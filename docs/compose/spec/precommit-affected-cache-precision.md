---
feature: precommit-affected-cache-precision
status: delivered
updated: 2026-08-23
branch: preview-cf
commits: 67f24d5f7293f2ecf4914f34d5b3f74cac05ba50..9ea0372a5
---

# Pre-commit Affected Cache Precision

## Report

**What was built** — The local pre-commit gate now resolves the merge-base of
`dev-cf`, selects task-level affected work, and keeps the comparison base out of
the task hash while hashing a normalized Workshop changed-path state. Workshop
unit tests use Vitest's changed-file graph; Resolver, Workflow, and Cloudflare
Workers verification remain independently cacheable. Vitest defaults, semantic
testing directories, and the actual pnpm transitive workspace closure replace
the former filename list in `vitest.config.ts`.

The repository root no longer pulls application workspaces into Turbo's global
internal-dependency hash. Root-only Playwright and development verification
belong to `@daoyuan/e2e` and `@daoyuan/dev-tooling`; shared ESLint and module-
boundary verification belong to `@daoyuan/verification`. The module-boundary
scan is now a cached task in the same affected graph, with an explicit closure
covering every source root it reads while excluding generated hidden Workflow
output and test-only files.

**Verification** — Focused affected-state behavior passed 2/2 tests; the
operational script contract passed 20/20 tests; Workshop test typechecking and
focused Workshop/verification lint passed. The first complete run after the
final structural changes passed 47/47 tasks in 2m21.441s while populating new
Workshop and lint keys. After the final module-boundary closure was populated,
an identical `pnpm check` reused 47/47 entries (Turbo 540ms, wall clock 0.79s).
The first `pnpm check:affected` populated four Workshop task identities while
passing 508 unit files / 3900 tests, 8 Workflow tests, 18 Workers tests, and 7
Resolver tests in 1m46.222s; its identical repeat reused 50/50 entries (Turbo
863ms, wall clock 1.85s). Both implementation commits ran the real Husky hook
with 50/50 cache hits; the final hook's Turbo phase completed in 3.558s. A
temporary root `src/cache-input-probe.ts` made Turbo select the module-boundary
task and include the probe in its input map; the probe was removed. Independent
review found that root-source omission, the fix was reverified, and focused
re-review passed with no remaining actionable finding.

**Journey log**

- Turbo's implicit affected base was `main`, but this delivery line is based on
  `dev-cf`; resolving the explicit merge-base removed the first whole-graph
  selection cause.
- Root internal workspace dependencies participate in Turbo's global hash.
  Moving e2e/dev/verification ownership into real workspaces made the root
  internal-dependency hash empty.
- Git's hook-injected `GIT_DIR` forked otherwise identical hashes. The hook now
  unsets only `GIT_DIR` and preserves the partial-commit index environment.
- Vitest selects by changed paths while Turbo and upstream tasks own current
  file contents. Hashing the normalized relevant path set keeps staged and
  committed representations equivalent without weakening cache safety.
- The remaining 5–11 second hot-path cost was an uncached direct module scan;
  moving it into its owning workspace exposed and fixed both a generated hidden
  input drift and the independently reviewed root `src/**` closure omission.

## [S1] Problem

Husky `pre-commit` delegated to `pnpm check:affected` without declaring an SCM
base. Turbo 2.10.5 therefore compared against its default `main`, while this
delivery line is based on `dev-cf`. In this checkout that made root task
configuration appear globally changed and selected the repository-wide graph
for small commits.

Workshop then exposed one aggregate `test` task. It serially ran Resolver Rust
tests, 508 ordinary Vitest files, Local World Workflow integration tests, and
Cloudflare Workers tests. Turbo could cache or miss only the aggregate, while
Vitest could not reuse a changed-file result because the affected task itself
was uncached.

Repository-wide `globalDependencies` and `globalEnv` mixed unrelated lint,
TypeScript, test, build, and release inputs. Separately, the root package's
workspace devDependencies caused Turbo to hash their complete internal source
closure globally: changing a verification test changed every task hash even
when each task's own input map was unchanged.

Two execution-environment details made cache behavior harder to trust and
diagnose. Git hooks inject a worktree-specific `GIT_DIR`, which forked Turbo's
hash from the same command run in the shell, and default Turbo output replayed
complete cached logs, making hits look like fresh test execution.

## [S2] Design

### [S2.1] One explicit local affected state

- `check:affected` resolves `git merge-base dev-cf HEAD` and exports that
  immutable commit as `TURBO_SCM_BASE` for both Turbo package selection and
  Workshop's Vitest changed-file selection.
- Before Turbo runs, Workshop derives the transitive `@daoyuan/workshop...`
  workspace closure from pnpm and computes `TURBO_SCM_STATE` from the sorted
  union of relevant committed, staged, unstaged, and untracked path names.
  Vitest's defaults and semantic full-suite triggers extend that closure. Git
  representation and base movement do not fork the key when the observable
  changed-path set is unchanged; Turbo task and upstream hashes own current
  file contents.
- The pre-commit hook unsets Git's injected `GIT_DIR` before invoking the public
  command, so a shell run and the real linked-worktree hook share hashes. It
  deliberately preserves `GIT_INDEX_FILE` and the caller's partial-commit
  index.
- Root `test`, `typecheck`, `lint`, `check`, and `check:affected` use
  `--output-logs=new-only`. Misses keep actionable output; hits show hashes
  without replaying historical suites.
- Root-only verification participates in the normal Turbo graph through owned
  workspaces. `validate:module-boundaries` is a cached
  `@daoyuan/verification` task in both complete and affected gates; its inputs
  mirror the source roots and workspace manifests the analyzer actually reads.

### [S2.2] Task-owned hash and workspace inputs

- Enable Turbo 2.10.5's `affectedUsingTaskInputs` future flag so `--affected`
  selects individual tasks inside a changed workspace instead of treating all
  tasks in that workspace as affected.
- Remove the repository-wide `globalDependencies` / `globalEnv` bucket.
  Declare ESLint, TypeScript, shared test setup, build environment, and release
  environment inputs only on their consumers. Keep `$TURBO_DEFAULT$` so source,
  manifests, lockfile dependency closure, and upstream task hashes stay
  authoritative.
- Keep the root package free of internal workspace dependencies. The root
  public Playwright commands remain orchestration entry points, while `e2e/`
  owns its TypeScript/ESLint workspace dependencies as `@daoyuan/e2e`.
  Root development helpers similarly belong to `@daoyuan/dev-tooling`.
- `@daoyuan/verification` owns the real repository ESLint composition and its
  internal dependencies. The root ESLint file is only a stable public shim.
  Consequently a verification implementation change invalidates verification
  and its real consumers, not every Turbo task through the root global hash.

### [S2.3] Workshop affected-test composition

- Add a Turbo `test:affected` transit task. Ordinary workspaces depend on their
  existing full `test`; Workshop overrides it with
  `vitest run --changed "$TURBO_SCM_BASE"` for ordinary unit tests.
- Workshop owns one affected-unit module. Vitest derives absolute
  `forceRerunTriggers` from its own default package/config triggers plus
  semantic testing and TypeScript configuration directories. The fingerprint
  filters Git's observable changed paths through those patterns and pnpm's
  authoritative transitive workspace closure. New or renamed setup files are
  covered without repeating filenames, while unrelated repository
  documentation does not change the Workshop unit cache key.
- Cache `test:affected` with `TURBO_SCM_STATE` as a hashed environment input and
  pass `TURBO_SCM_BASE` through only to the Vitest command. Relevant changed
  paths, renames, deletions, and untracked tests change the key; moving the same
  changed path from the index into `HEAD` does not. An unresolved base or
  unreadable dependency closure fails closed.
- Request `test:resolver-wasm`, `test:workflow`, and
  `test:workflow:cloudflare` as independent cacheable tasks. Workflow and
  Workers depend on one commandless `test:runtime-inputs` task that owns shared
  runtime code while excluding presentation-only UI/routes/styles and
  generated Rust targets.
- Keep Workshop's public full `test` coverage unchanged. The full repository
  gate still runs Resolver, unit, Workflow, and Workers verification; only its
  Turbo composition and log presentation change.

### [S2.4] Failure and verification behavior

- Failure to resolve `dev-cf`, fingerprint relevant Git state, or execute any
  selected lint, typecheck, unit, Resolver, Workflow, Workers, root
  verification, or module-boundary task fails the hook. There is no fallback
  to a moving ref, an empty key, or a silently broader/smaller suite.
- The cached module-boundary task owns its analyzer implementation, root
  `tsconfig.json`, every workspace manifest, all scanned app/package/tooling
  source roots, generated Registry/Resolver inputs, shared test setup, and root
  `src/**`. It excludes tests, fixtures, and hidden generated Workflow output
  that the analyzer itself never reads.
- Architecture documentation records the final workspace ownership and the
  distinction between the fast affected gate and complete `pnpm check`.
  Operational-contract tests protect the public commands, hook environment,
  task graph, and root dependency boundary.
- Verification must prove both safety and reuse: run each complete/affected
  gate once to populate changed keys, repeat it unchanged to demonstrate cache
  hits, and finally exercise the real Git hook rather than inferring hook
  behavior from a shell command.

## [S3] Out of Scope

- Remote cache login, cache eviction policy, cache-directory cleanup, or CI
  provider configuration.
- Replacing affected tests with assertion-count thresholds or weakening the
  full `pnpm check` / pre-push `pnpm verify:local` coverage.
- Changing product runtime, public URLs/APIs, persisted data, provider state,
  deployments, Git remotes, or `dev-cf` itself.

## Tasks

- [x] T1: Pin the affected comparison to the `dev-cf` merge-base, normalize
  the linked-worktree hook environment, and suppress replayed cache-hit logs —
  acceptance: shell and real-hook runs share task hashes; unresolved baseline
  fails closed; cache hits remain visibly distinct (covers: S2.1, S2.4)
- [x] T2: Replace global hash buckets and root internal dependency closure with
  task/workspace-owned inputs — acceptance: the root internal-dependency hash
  is empty and a verification-only edit leaves unrelated app hashes unchanged
  (covers: S2.2; depends: T1)
- [x] T3: Give Workshop one cache-safe affected-unit contract — acceptance:
  UI changes use Vitest's changed graph, semantic setup/config changes force all
  508 files, dirty and untracked relevant state changes the key, staged and
  committed representations remain equivalent, and unrelated docs do not
  (covers: S2.1, S2.3; depends: T1)
- [x] T4: Keep Resolver, Workflow, and Workers independently cacheable with
  shared runtime ownership — acceptance: presentation-only changes exclude
  them, runtime/config changes select the owning suites, and identical reruns
  hit cache (covers: S2.2, S2.3; depends: T2, T3)
- [x] T5: Preserve complete gates and document/verify the final command
  contract — acceptance: focused verification, fresh and repeated
  `pnpm check`, fresh and repeated `pnpm check:affected`, and the real commit
  hook pass with the expected cache behavior (covers: S2.1-S2.4; depends:
  T1-T4)
