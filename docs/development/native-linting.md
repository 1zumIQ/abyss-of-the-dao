# Native linting

The existing 21 workspace `lint` commands run Oxlint with its tsgolint backend,
then residual ESLint checks through `tooling/verification/lint.mjs`. Both
invocations receive the existing targets and `--max-warnings=0`; a failure
stops the command. The native integration regressions run as the push smoke
check described below.

No formatter runs; the root .editorconfig records the whitespace style, and the
[formatting policy](../decisions/2026-11-13-formatting-policy.md) records the
decision not to adopt one.

This implements [#152](https://github.com/1zumIQ/abyss-of-the-dao/issues/152).
The verification workspace owns the pinned `oxlint@1.89.0` and
`oxlint-tsgolint@7.0.2005` dependencies.
The runner uses that workspace's executables without changing the caller's
working directory. Native target paths are normalized because Oxlint rejects
E2E's existing `../playwright.config.ts` argument. `--no-ignore` prevents
Git/ESLint ignore files from narrowing the existing selection; the native
configuration's explicit ignores still apply.

Argument tokenization distinguishes file targets from option values, including
split forms such as `--format json` and `--max-warnings 0`, short aliases and
the `--` delimiter. The runner records the pinned Oxlint CLI's value-taking
options and leaves validation to the engines. Repeated warning thresholds use
the final value, matching ESLint and allowing command-line overrides of the
workspace default.

## Rule ownership

| Check | Executor |
| --- | --- |
| Type correctness, `noUnusedLocals`, `noUnusedParameters` | tsrs through existing `typecheck` commands |
| Lint without semantic type information | Oxlint, including compatible JS rules |
| Standard type-aware lint, including Promise and unsafe rules | tsgolint through Oxlint's `typeAware: true` |
| Custom constructor-signature cause check | Residual ESLint, with the limitation below |
| Character Creator Vue scripts and templates | Existing ESLint policy; Vue types still use vue-tsc |
| Effect migration rules and their baselines | Oxlint JS plugins; see [Effect migration ratchets](#effect-migration-ratchets) |

All 25 previously enabled standard type-aware rules run through tsgolint.
These include `await-thenable`, `no-floating-promises`, `no-misused-promises`,
`prefer-promise-reject-errors`, and the enabled `no-unsafe-*` rules. None remain
enabled in the effective TypeScript ESLint configuration. Oxlint's `typeCheck`
option is not enabled: compiler diagnostics belong to tsrs.

Of 118 original rules on representative production app TypeScript, only
`daoyuan-errors/caught-error-cause` remains enabled in ESLint. This does not mean
117 rules have native implementations: unused bindings and JSX name/duplicate
attribute correctness move to the compiler, and six syntax rules run as Oxlint
JS plugins. The latter reuse the existing React deprecated/render-return rules,
React Hooks config/gating/purity rules and Next location-assignment rule through
`oxlint-compat.mjs`. Module boundaries and custom error-constructor forwarding
also run as Oxlint JS plugins. Built-in `preserve-caught-error` runs in Oxlint.

`.oxlintrc.json` records migrated rules, severity, options and scopes. Default
correctness rules are disabled to avoid introducing a second recommended
policy. `tooling/verification/eslint.config.mjs` directly enables the residual
cause rule and Character Creator Vue policy. It no longer loads the full
Next/strict TypeScript policy only to disable the migrated rules through a
bridge. The Vue files retain their TypeScript recommended rules, Vue script
and template checks, and module boundaries. All selected files still receive
syntax parsing and unused-disable checks; tests, specs and E2E files with no
residual typed rule do not start an ESLint type project.

Native exceptions use `oxlint-disable` directives; retained rules use
`eslint-disable`. Both engines reject unused directives. React/Next and Promise
exceptions were migrated with their rules, preserving their reasons.

### Custom typed-rule exceptions

`daoyuan-errors/caught-error-cause` resolves a custom error constructor's
signature when a caught value is passed positionally. A parameter named
`cause` is accepted; the same call with a parameter named `details` is rejected.
Its existing integration test preserves both outcomes. Object-shaped causes
and the existing untyped-file behavior are unchanged.

`daoyuan-isolate/settled-isolate-state` is the second residual typed rule. It
rejects a function that stores a Promise, or an object or collection holding
one, in a module-scope binding or on `globalThis` in Worker and package
sources, because workerd ties pending work to the request that created it
([#692](https://github.com/1zumIQ/abyss-of-the-dao/issues/692)). Whether a value
is a Promise needs the type checker, and no native rule covers it.

For disk-file lint commands, `typed-rule-parser.mjs` first parses syntax and
requests the original typed parser only when a rule needs types: a constructor
signature for a positional caught error, or a function that writes to a
module-scope binding or `globalThis`. The second test applies only to the
files the isolate-state rule lints, through its own parser entry in the ESLint
configuration. Each parser decision shares its rule's syntax classification;
there is no filename allowlist or text heuristic. Explicit Cloudflare projects
retain their original parser options. The runner enables this optimization only
for disk inputs. Editors and ordinary ESLint API calls retain eager
ProjectService parsing so unsaved imported declarations keep working. Files
without a type project use the original syntax parser directly.

This exception is based on the selected tsgolint release's extension mechanism,
not just Oxlint JS plugins lacking parser services. In
[tsgolint v7.0.2005](https://github.com/oxc-project/tsgolint/blob/v7.0.2005/CONTRIBUTING.md#adding-a-new-rule),
adding a semantic rule requires Go source under `internal/rules`, registration
in the binary and a rebuild. The shipped version has no project-level custom
rule loader. `OXLINT_TSGOLINT_PATH` can select a rebuilt executable, but adopting
that path would require maintaining a custom compiler/linter build. Keep these
semantic rules on ESLint until an equivalent supported implementation is
available; do not move generic typed rules back to ESLint for these exceptions.

### Compiler and file scopes

The shared TypeScript base enables `noUnusedLocals` and `noUnusedParameters`.
Test projects now include `.tsx`; E2E Workshop fixtures use their owning
Workshop aliases in `tsconfig.workshop.json`. Root tooling includes its TSX
fixtures, and app build/test configurations include previously lint-only TS
configuration files. All 42 tsrs projects and the existing vue-tsc project
inherit the unused flags. Compiler unused-binding semantics replace the ESLint
TypeScript unused-variable policy, including compiler underscore exemptions.
JavaScript unused bindings remain an Oxlint warning.

The native application override supplies browser and Node globals for both
JavaScript and TypeScript. Syntax rules that inspect scope, including the Next
navigation compatibility rule, can therefore distinguish global
`location`/`window` from locally shadowed bindings in TS and TSX.

- `*.test.*` skips strict typed lint; `*.spec.*` retains it. Both skip production
  error-cause checks.
- Wiki and Check IP Worker entrypoints retain their strict typed-rule exclusion.
- The root Playwright project explicitly declares Node types. Native discovery
  uses that root project, not E2E's separate compiler project.
- Wiki's retired notification classes, the Notifications Worker source and Monitoring
  tracing have local `tsconfig.json` files extending their existing Cloudflare projects. tsgolint's nearest-project
  discovery therefore uses the proper Worker types. ESLint retains the explicit
  Cloudflare project only for the custom cause rule.
  Module graph discovery excludes `tsconfig.json` metadata from runtime nodes;
  ordinary JSON resources and resolved JSON imports retain boundary checks.
- All 19 Character Creator Vue files retain their existing ESLint policy,
  without enabling React Hooks rules.
- Turbo hashes the native configuration, runner and JS plugins. Verification
  tests and unused analysis include the root native configuration as an input.
  E2E lint and typechecking include Wiki/Workshop source transit hashes and the
  root Playwright configuration, so app changes invalidate fixture checks.

## Effect migration ratchets

The [Effect decision](../decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md)
is enforced by six syntactic rules. All run in Oxlint as JS plugin rules, so
none adds an ESLint type project; ESLint does not run them on the Character
Creator Vue files, which do not use Effect.

| Rule | Scope | Baseline |
| --- | --- | --- |
| `daoyuan-effect/no-barrel-import`: `from 'effect'`, including `import type`, re-exports and `import('effect')` | Every linted file | None |
| `daoyuan-effect/run-through-kit`: `Effect.run*` and its `*With` forms, by member, named import, destructuring or re-export (`export { runSync } from`, `export * from 'effect/Effect'`), and any import of `effect/ManagedRuntime` | Everything except `packages/effect-kit` and `*.test.*`/`*.spec.*` files | None |
| `daoyuan-effect/no-patched-time`: Vitest's fake-timer API (`vi.useFakeTimers`, `vi.setSystemTime`, `vi.advanceTimersByTime*`, `vi.runAllTimers*`, `vi.getTimerCount`, …) through `vi`, `vitest` or a renamed import, destructured or called, and clock spies (`vi.spyOn(Date, 'now')`, `vi.spyOn(performance, 'now')`) | Every linted file | Per workspace |
| `daoyuan-errors/no-silent-swallow`: a `catch` whose body is empty, a comment, `;` or `void error;`, and a rejection handler (`.catch`, `['catch']`, `.then(_, handler)`) that returns nothing (`() => undefined`, `() => null`, `() => {}`, `noop`) | Production code, the scope of the other cause rules | Per workspace |
| `daoyuan-errors/explained-effect-discard`: `Effect.ignore`/`ignoreCause`, and an `Effect.catch*` handler that only returns `Effect.void` or `Effect.succeed(undefined)`, without a comment on the line directly above the call or its statement | Production code | None |
| `daoyuan-effect/no-raw-timers`: `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` (bare, on `globalThis`/`window`/`self`/`global`, or destructured from them), `AbortSignal.timeout`, and any import of `timers` or `timers/promises` | Non-test source of every workspace, except the files the override lists | None |

The rules live in `tooling/verification/effect-rules/oxlint-plugin.mjs` and,
for the swallow rule, beside the other cause rules in
`tooling/verification/error-causes/eslint-plugin.mjs`. Their tests are
`tooling/verification/tests/lint-ratchets.test.ts`.

A comment does not exempt a swallowed failure. A deliberate one keeps an
`oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- <why losing it is
correct>` directive; a site behind a directive never counts against a baseline.
In Effect code the [guide](./effect.md#failures) asks for the reason as a
comment, so `explained-effect-discard` accepts a comment directly above the
discarding call.

### Baselines

The two baselined rules accept the violations that existed when they were
introduced, and the count can only go down. Each workspace keeps its own
`lint-baseline.json` at its root, mapping each rule to files (relative to that
root) and their counts, so workstreams that fix different workspaces never edit
the same file. A file belongs to the workspace whose directory contains it;
root files such as `playwright.config.ts` belong to a root baseline.

Lint fails when a baselined file has more violations than its entry (every
site is reported, since the rule cannot tell which is new), fewer, or none,
and when an entry names a file that no longer exists or that the workspace's
lint command does not reach (`lint.mjs` checks these before running the
engines). The two fewer cases report `Stale baseline: run pnpm lint:baseline`.

```sh
pnpm lint:baseline                  # prune every baseline: lowers or removes entries, never adds or raises
pnpm lint:baseline packages/auth    # prune only the named workspaces
pnpm lint:baseline --add            # record the current counts exactly, adding and raising entries
```

Pruning is always safe to run, including on a merged tree whose baselined
files were fixed or deleted on other branches; a workspace left with nothing
loses its file. `--add` is the deliberate exception: use it to adopt a new
ratchet rule or a widened detection, and say why in the commit.

Two limits are accepted. A baseline counts violations per file, so removing
one violation and adding another in the same file keeps the count and passes.
And `--add` can raise a count, so review treats any increase in a
`lint-baseline.json` as a change that needs its own justification.

Files outside every workspace (root files such as `playwright.config.ts`,
which E2E's lint reaches) have no baseline: their violations always fail,
`--add` refuses to record them, and lint rejects a `lint-baseline.json` at the
repository root. Both run Oxlint once over every
workspace's lint targets with only the ratchet rules enabled, in about two
seconds.

A workspace's baseline is an input of its Turbo `lint` task only: every other
task excludes `lint-baseline.json`, and Knip lists it with the other
registration files.

### Where no-raw-timers applies

The `daoyuan-effect/no-raw-timers` override in `.oxlintrc.json` covers the
non-test source of every workspace: `apps/*/src`, `packages/*/src` and
`tooling/*/src`, plus all of `packages/effect-kit`, `tooling/daoyuan-ops-cli`
and `tooling/dev`. Test files and `src/**/testing` helpers are outside it, as
are workspace `tooling` scripts and e2e fixtures, which run against real
services in real time.

The next override turns the rule off file by file. Each file is there for one
of two reasons:

- Its job is a platform timer: `packages/effect-kit/src/timer-port.ts`, the
  `TimerPort` seam itself; the ops CLI fixtures that hang on purpose
  (`src/kernel/testing/fixture-operation.ts`, `scripted-daoyuan.mjs`); and
  the task hops that need the platform's own timer task to order work
  (`packages/auth/src/browser/default-adapters.ts`,
  `packages/editor/src/authoring/ui/state/draft-editor-provider.tsx`,
  `apps/wiki/src/platform/providers/cloudflare/wiki-datasets.ts`). A comment
  at each call says why.
- It still holds a raw deadline or timer type to move onto the kit:
  `apps/workshop/src/platform/cloudflare-queue-api.ts` and
  `tooling/response-store/src/cloudflare.ts` (`AbortSignal.timeout` on a
  fetch), and `packages/applause/src/client/client-store-contract.ts` (a
  timer handle type in its injected-timer options). Remove the file from the
  list when you move it.

Add a file only for the first reason. Then run `pnpm --filter <workspace> lint`.

## Diagnostic compatibility

The earlier full native trial found 16 unsafe diagnostics in Workshop response
stream readers. DOM declares typed byte chunks, while the generated Worker
`Body` getter defaults to an untyped `ReadableStream`. Their merged declarations
produce different inference in JavaScript TypeScript and the native checker.

`apps/workshop/src/platform/providers/cloudflare/fetch-body.d.ts` restores the
byte-stream type on `Request.body` and `Response.body` at the ambient type
boundary. This matches the DOM fetch-body contract and leaves generated Worker
declarations and runtime readers intact. The unsafe rules remain active across
their original scopes. The native regression suite checks both a valid byte
reader and deliberate unsafe assignments, calls, arguments, returns and member
access, so disabling those rules cannot make the compatibility test pass.

## Profiling and optimization

Profiling the same 2,060 selected Workshop files identified these JS-plugin
costs. Times sum rule creation and visitor callbacks in an instrumented run;
they are attribution data, not independent command durations.

| JS rules | Before optimization |
| --- | ---: |
| React Hooks `config`, `gating`, `purity` shared compiler analysis | 4.801 s |
| React `require-render-return` | 0.875 s |
| React `no-deprecated` | 0.868 s |
| `daoyuan-boundaries/path-imports` | 0.742 s |
| Next relative location assignment | 0.008 s |
| `daoyuan-errors/error-options` | 0.005 s |

The React Hooks package already caches one compiler result across the three
rules. In this run `gating` incurred the cache miss, so its reported cost must
not be interpreted as three separate compiler passes. ESLint's separate stats
run took 11.147 s: parsing accounted for 8.400 s, while the custom cause rule
itself took only 0.022 s.

The optimization preserves the existing diagnostics and enabled rules:

- The disk-input parser requests types only at signature-sensitive cause sites.
  Its follow-up ESLint stats run took 8.935 s, including 6.584 s parsing. This is
  a single instrumented sample; the complete-command comparison is below.
- `patches/eslint-plugin-react-hooks@7.1.1.patch` sets `cloneInputAst: false` and
  `code: false` in both development and production lint bundles. Each transform
  receives a fresh, locally owned AST, and its output was discarded. Compiler
  visitors and diagnostic events still run; only the unused clone and printed
  Babel output are skipped. The shared compiler callbacks fell to 4.526 s in
  the follow-up instrumented run. See [Babel's options](https://babeljs.io/docs/options#cloneinputast).
  Remove this patch when the upstream lint path skips these same unused steps.
- Compatibility adapters load the exact existing React/Next rule modules they
  use instead of importing every rule from the package entrypoints. The imported
  rule objects are identical to the prior exports.

Remaining React component analysis and module-boundary checks retain their
existing implementations. No rules, source targets, warning thresholds or
exception checks were removed to achieve the improvement.

## Residual configuration cleanup

The residual configuration now belongs entirely to the verification workspace.
The single-consumer `@daoyuan/config/eslint/next` factory, native disabling bridge
and their unused dependencies have been removed. App declarations of
`eslint-config-next` remain because their Babel dependency fixes Next/Vinext
optional-peer identity; they no longer supply lint policy.

Before and after cleanup, effective configurations were compared for all 3,754
tracked JavaScript, TypeScript and Vue files. Reporting rule severities/options,
parser selection, typed-project scopes and unused-disable behavior were
unchanged. The only retired active rules were two JSX scope markers on 13 app
MJS files; neither reports diagnostics and neither had an unused-variable rule
consumer. Inherited Babel-only parser options, unused React/import settings
and app globals were also removed from ESLint; the remaining cause rule does
not inspect globals, and native rules retain their existing globals.

## Measurements and verification

Measured on 2026-10-23 with macOS 26.6.2, Apple M5 Pro (18 logical CPUs,
48 GiB RAM), and Node 24.15.0. The optimized implementation is Git tree
`928a208256b3b2460d50d749812314aecdda7423`, recorded through a temporary index
excluding documentation and unrelated agent-file edits. The normal index was
not changed.

Each before/after group contains three sequential runs with fresh processes
and warm filesystem caches, using the same Workshop targets and enabled rules.
The selected 2,060-file content digest remained
`bc24e97993ecded5a76f7b20dc4ba83600c9ff8a51b02e8e41068f64c43dc9dc`.
Commands directly launch the pinned Node executables, including the current
lint runner for the complete pipeline; pnpm/Turbo startup is not included.
No other repository checks ran alongside these measurements.

| Execution | Before median (range) | After median (range) | Wall-time reduction |
| --- | ---: | ---: | ---: |
| Complete lint: Oxlint + tsgolint + residual ESLint | 20.848 s (20.798–21.105) | 18.910 s (18.808–19.663) | 9.3% |
| Oxlint + tsgolint, including all JS-plugin rules | 10.801 s (10.677–10.882) | 10.098 s (9.984–10.352) | 6.5% |

Median sampled peak process-tree RSS was 5.474 → 5.576 GiB for the complete
pipeline and 5.685 → 5.431 GiB for Oxlint/tsgolint. These results do not establish
a memory improvement. RSS was sampled about every 50 ms; shared pages may be
counted more than once and brief peaks can be missed. These local samples do
not establish a universal or CI speedup. The earlier 2.529 s typed-only trial
omitted ordinary rules and is not an equivalent-coverage replacement result.

A separate `TURBO_FORCE=true pnpm lint` sample passed all 21 workspaces with
zero cache hits in 25.256 s, with 7.926 GiB sampled peak
process-tree RSS. This single aggregate sample includes pnpm/Turbo startup and
is separate from the three-run Workshop comparison.

To repeat the complete commands:

```sh
pnpm --filter @daoyuan/workshop lint
TURBO_FORCE=true pnpm lint
```

Validation of the optimized implementation:

- `pnpm check`: all 44 static tasks passed without cache hits, then all 20 test
  tasks passed (one cached). Verification ran 253 tests; existing opt-in/provider
  skips remain unchanged.
- `pnpm build:cloudflare`: all five tasks passed (Catalog Data cached).
- Frozen-lockfile installation with lifecycle scripts disabled and
  `git diff --check` passed. The dependency change only adds the Hooks patch and
  its hash; dependency versions remain unchanged.
- Cause-rule tests preserve imported constructor signatures through both
  ProjectService and explicit projects, same-file updates, default API unsaved
  cross-file updates, object causes, nested catches/functions and directives.
  Existing native, Vue, browser-global and CLI-option regressions still pass.
- Patched and original Hooks bundles produced identical messages, locations
  and configuration errors on valid/invalid purity, gating and target fixtures.
  Six persistent tests exercise both installed development and production bundles.
- Independent review found no remaining actionable issue in the optimization.

These results establish local macOS ARM64 verification. They do not establish
execution on other hosts or deployment acceptance.

### Push smoke verification

`tooling/verification/tests/native-lint.smoke.test.ts` retains the 12 native,
residual and compiler integration contracts. The regular verification unit
suite excludes it, so `pnpm check` does not run it in CI. `pnpm verify:local`,
called by the pre-push hook, runs `pnpm test:smoke:native-lint` as its final
step, serially after the other verification completes. The smoke command also
runs directly from the repository root through Turbo, with one task at a time.
Its cache inputs include the verification workspace, lint and compiler
configuration, workspace package manifests, dependency patches and the source
transit chains for E2E, Scripts, Wiki and Workshop. The lockfile and pinned tool
versions remain part of Turbo's dependency hashes. Temporary fixture files are
not cached as outputs.
Its real lint and compiler subprocesses and fixture lifetimes remain unchanged;
`TURBO_FORCE=true pnpm test:smoke:native-lint` forces execution.
