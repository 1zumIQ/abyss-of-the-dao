---
feature: precommit-affected-cache-precision
status: delivered
updated: 2026-08-27
branch: dev-cf
commits: 7f7b66b4451686a06ffe53493a22b362006bfefe..38571e9ab
---

# Pre-commit Affected Cache Precision

## Report

**What was built** — The local pre-commit gate now resolves the merge-base of
`dev-cf` and lets Turbo select affected work. Root `pnpm check` and
`pnpm check:affected` request the same explicit task identities: typecheck,
lint, unit, Resolver, Workflow, Cloudflare Workers, and module boundaries.
Ordinary workspaces expose their Vitest command as `test:unit`; Workshop adds
the three runtime-specific test tasks. No transit test task, second Git
fingerprint, or affected-only unit task coordinates the same suites.

The repository root no longer pulls application workspaces into Turbo's global
internal-dependency hash. Root-only Playwright and development verification
belong to `@daoyuan/e2e` and `@daoyuan/dev-tooling`; shared ESLint and module-
boundary verification belong to `@daoyuan/verification`. The module-boundary
scan is now a cached task in the same affected graph, with an explicit closure
covering every source root it reads while excluding generated hidden Workflow
output and test-only files.

**Verification** — The final 2026-08-27 operational contract passed 20/20
tests. Full and affected Turbo dry-runs each resolved 50 real tasks, with no
unexpected aggregate/transit task and zero hash mismatches for the shared task
identities. A fresh `pnpm check` passed 50/50 tasks in 3m18.278s, including 516
Workshop unit files / 3928 tests, 8 Workflow tests, 31 Workers tests, 7 Resolver
tests, and the 3500-source module-boundary scan. The immediately following
`pnpm check:affected` selected the same 50 tasks because the root task graph was
part of the change, reused all 50 exact hashes, and completed in 11.008s. This
was followed by another complete `pnpm check`, which reused the same 50/50
entries in the reverse direction and completed in 15.139s. Together these runs
prove the selection flag changes which packages are requested without changing
the cache identity of any selected task. No `test:affected`, `test:full`,
`test:runtime-inputs`, `TURBO_SCM_STATE`, Vitest changed-file selection, or
Turbo experimental affected-input flag remains. After the final hook-contract
assertion was updated, the complete graph again passed 50/50 tasks with the
checkout's noisy Git fsmonitor disabled for that invocation (45 cached,
9.478s); the immediately following affected gate reused 50/50 entries in 305ms.

**Journey log**

- Turbo's implicit affected base was `main`, but this delivery line is based on
  `dev-cf`; resolving the explicit merge-base removed the first whole-graph
  selection cause.
- Root internal workspace dependencies participate in Turbo's global hash.
  Moving e2e/dev/verification ownership into real workspaces made the root
  internal-dependency hash empty.
- Git's hook-injected `GIT_DIR` forked otherwise identical hashes. The hook now
  unsets only `GIT_DIR` and preserves the partial-commit index environment.
- The remaining 5–11 second hot-path cost was an uncached direct module scan;
  moving it into its owning workspace exposed and fixed both a generated hidden
  input drift and the independently reviewed root `src/**` closure omission.
- A cacheable command hidden inside another Turbo task does not populate its
  standalone task cache. Complete and affected gates therefore request the
  real test leaves directly instead of routing through an aggregate or transit
  task.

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
  immutable commit as `TURBO_SCM_BASE` for Turbo's affected selection. Turbo's
  task inputs and upstream hashes remain the only test-cache state.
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

- Use Turbo's stable package-level `--affected` selection. Tasks selected for an
  affected workspace still use their normal content-driven hashes, so unchanged
  leaves hit cache without a pre-release task-selection mode.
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

### [S2.3] Stable test task identities

- Every ordinary Vitest workspace exposes its real command as `test:unit`.
  Workshop exposes `test:unit`, `test:resolver-wasm`, `test:workflow`, and
  `test:workflow:cloudflare` as four independently cacheable tasks.
- Root complete and affected gates request those exact task names. The affected
  gate adds only `--affected`; it never substitutes another command or cache
  identity for a selected suite.
- Unit, Workflow, and Workers use safe package-default source inputs plus shared
  test configuration. Resolver keeps its isolated Rust/package/lockfile input
  boundary. No negative-glob transit task models a second dependency graph.
- Keep Workshop's public full `test` coverage unchanged for direct workspace
  use. Root orchestration uses the independent Turbo tasks without re-running
  the Workshop aggregate command.

### [S2.4] Failure and verification behavior

- Failure to resolve `dev-cf` or execute any selected lint, typecheck, unit,
  Resolver, Workflow, Workers, root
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
- [x] T3: Give complete and affected gates one explicit test graph — acceptance:
  both commands request the same real test leaves, Workshop unit tests have one
  task identity, and no transit, Git fingerprint, or affected-only unit runner
  remains (covers: S2.1, S2.3; depends: T1)
- [x] T4: Keep all four Workshop suites independently cacheable with safe input
  ownership — acceptance: complete and affected gates reuse the same task
  identities, unchanged leaves hit cache, and no pre-release affected mode or
  negative-glob dependency model is required (covers: S2.2, S2.3; depends:
  T2, T3)
- [x] T5: Preserve complete gates and document/verify the final command
  contract — acceptance: focused verification, fresh and repeated
  `pnpm check`, fresh and repeated `pnpm check:affected`, and the real commit
  hook pass with the expected cache behavior (covers: S2.1-S2.4; depends:
  T1-T4)
