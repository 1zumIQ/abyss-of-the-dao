# Native linting

The workspace `lint` commands run Oxlint with its tsgolint backend,
then residual ESLint checks through `tooling/verification/lint.mjs`. Both
invocations receive the existing targets and `--max-warnings=0`; a failure
stops the command. The native integration regressions run as the push smoke
check described below.

No formatter runs; the root .editorconfig records the whitespace style, and the
[formatting policy](../decisions/2026-11-13-formatting-policy.md) records the
decision not to adopt one.

## Rule ownership

| Check | Executor |
| --- | --- |
| Type correctness, `noUnusedLocals`, `noUnusedParameters` | tsrs through existing `typecheck` commands |
| Lint without semantic type information | Oxlint, including compatible JS rules |
| Standard type-aware lint, including Promise and unsafe rules | tsgolint through Oxlint's `typeAware: true` |
| Custom constructor-signature cause check | Residual ESLint, with the limitation below |
| Character Creator Vue scripts and templates | Existing ESLint policy; Vue types still use vue-tsc |
| Effect migration rules and their baselines | Oxlint JS plugins; see [Effect migration ratchets](#effect-migration-ratchets) |

Oxlint's `typeCheck` option is not enabled: compiler diagnostics belong to tsrs.

`.oxlintrc.json` records migrated rules, severity, options and scopes. Default
correctness rules are disabled to avoid introducing a second recommended
policy. `tooling/verification/eslint-config.mjs` directly enables the residual
cause rule and Character Creator Vue policy. It no longer loads the full
Next/strict TypeScript policy only to disable the migrated rules through a
bridge. The Vue files retain their TypeScript recommended rules, Vue script
and template checks, and module boundaries. All selected files still receive
syntax parsing and unused-disable checks; tests, specs and E2E files with no
residual typed rule do not start an ESLint type project.

Native exceptions use `oxlint-disable` directives; retained rules use
`eslint-disable`. Both engines reject unused directives. React/Next and Promise
exceptions were migrated with their rules, preserving their reasons.

### Workspace overrides

Every workspace's Turbo `lint` task hashes the root `.oxlintrc.json`, so a rule
kept there reruns all of them. A rule for one workspace lives in that
workspace's `oxlint-overrides.json`, which holds only Oxlint `overrides` whose
globs are relative to the workspace. `tooling/verification/lint-config/oxlint.mjs`
appends the overrides of the workspaces a command lints, their globs prefixed
with the workspace directory, after the root's, and writes the result next to
the root file for that run, where Oxlint resolves globs, ignores and plugins the
same way. A workspace without the file lints with `.oxlintrc.json` itself.
Oxlint's own `extends` cannot do this: it resolves the extended file's globs
from the extending file and drops `settings` and `ignorePatterns`.

Of the workspace's tasks only `lint` hashes the file; builds, typechecks, unit,
probe and browser suites exclude it, as they exclude `lint-baseline.json`. So
changing one workspace's rule reruns that lint and the Verification suites that
read every file, while a change to `.oxlintrc.json`, a JS plugin or the
composition still reruns every lint. The pre-commit hook, `check:quick` and
`pnpm lint:baseline` compose the overrides of the workspaces they lint the same
way; an editor integration that reads `.oxlintrc.json` alone sees only the shared
rules. The root file keeps the shared rules, plugins and scopes, and a test
fails when it gains an override confined to one workspace, or when a workspace
widens an exemption from the [Effect rules](#effect-owned-and-effect-free-files)
beyond named files.

### Custom typed-rule exceptions

`daoyuan-errors/caught-error-cause` resolves a custom error constructor's
signature when a caught value is passed positionally. A parameter named
`cause` is accepted; the same call with a parameter named `details` is rejected.
Its existing integration test preserves both outcomes. Object-shaped causes
and the existing untyped-file behavior are unchanged.
It covers every constructed failure a `catch` throws, tagged errors included, and
a factory call (`throw unavailable('…')`) that is not handed the caught value.
A `Response` is an answer, not a failure, and stays outside it.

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
- The Character Creator Vue files retain their existing ESLint policy,
  without enabling React Hooks rules.
- Turbo hashes the native configuration, runner and JS plugins. Verification
  tests and unused analysis include the root native configuration as an input.
  E2E lint and typechecking include Wiki/Workshop source transit hashes and the
  root Playwright configuration, so app changes invalidate fixture checks.

## Effect migration ratchets

The [Effect decision](../decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md)
is enforced by twelve syntactic rules. All run in Oxlint as JS plugin rules, so
none adds an ESLint type project; ESLint does not run them on the Character
Creator Vue files, which do not use Effect.

| Rule | Scope | Baseline |
| --- | --- | --- |
| `daoyuan-effect/no-barrel-import`: `from 'effect'`, including `import type`, re-exports and `import('effect')` | Every linted file | None |
| `daoyuan-effect/no-zod-named`: the `z` or default export of `'zod'`, imported or re-exported by name. esbuild keeps every Zod locale for it, so write `import * as z from 'zod'`; `import type { z }` passes | Every linted file | None |
| `daoyuan-effect/run-through-kit`: `Effect.run*` and its `*With` forms, by member, named import, destructuring or re-export (`export { runSync } from`, `export * from 'effect/Effect'`), and any import of `effect/ManagedRuntime` | Everything except `packages/effect-kit` and `*.test.*`/`*.spec.*` files | None |
| `daoyuan-effect/no-patched-time`: Vitest's fake-timer API (`vi.useFakeTimers`, `vi.setSystemTime`, `vi.advanceTimersByTime*`, `vi.runAllTimers*`, `vi.getTimerCount`, …) through `vi`, `vitest` or a renamed import, destructured or called, and clock spies (`vi.spyOn(Date, 'now')`, `vi.spyOn(performance, 'now')`) | Every linted file | Per workspace |
| `daoyuan-errors/no-silent-swallow`: a `catch` whose body is empty, a comment, `;` or `void error;`, and a rejection handler (`.catch`, `['catch']`, `.then(_, handler)`) that returns nothing (`() => undefined`, `() => null`, `() => {}`, `noop`). Also a `catch` that only returns a bare fallback (nothing, a literal, a name, `[]`, `{}`), unless a comment in the block says what the fallback means or the `try` calls a platform parser that has no other answer (`new URL`, `JSON.parse`, `BigInt`, `RegExp`, `atob`, `decodeURIComponent`) | Production code, the scope of the other cause rules | None |
| `daoyuan-errors/explained-effect-discard`: `Effect.ignore`/`ignoreCause`, `Effect.orElseSucceed`, an `Effect.catch*` handler that only returns `Effect.void` or `Effect.succeed(undefined)`, a catch-all (`catch`, `catchCause`, `catchDefect`) or a `match` `onFailure` that never reads the failure, and an `Effect.result` whose `.failure` nothing reads, without a comment on the line directly above the call or its statement. A `catchTag` or `catchIf` that answers with a value has named the failure and passes | Production code | None |
| `daoyuan-errors/no-defect-as-failure`: `Effect.catchDefect(Effect.fail)`, piped or data-first, and the same written as `(defect) => Effect.fail(defect)`. A handler that converts only the defects it recognizes, or wraps them, passes | Production code | None |
| `daoyuan-errors/map-error-keeps-cause`: an inline `Effect.mapError` callback, `catch` of `Effect.try`/`tryPromise`, `declare` of `portStep`/`declareFailures`, or catch-all that fails with a new error, which ignores the failure it maps, or only reads its fields or tests its type. Using the value itself or its `cause` passes; a mapper passed by name is not checked | Production code | None |
| `daoyuan-effect/no-raw-timers`: `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval` (bare, on `globalThis`/`window`/`self`/`global`, or destructured from them), `AbortSignal.timeout`, and any import of `timers` or `timers/promises` | Non-test source of every workspace, except the files a workspace's overrides list | None |
| `daoyuan-effect/no-timer-seam`: a timer armed through any other object (`timers.setTimeout`, `scope.timers.clearTimeout`, `frame.window.setTimeout`), a timer method taken out of one (`const { setTimeout: schedule } = timers`, `const schedule = timers.setTimeout`), and a value import from `@daoyuan/effect-kit/timer-port` (`systemTimers`, `windowTimers`). A `TimerPort` type and `runnerTimers(runner)` are not seams | Effect-owned source: see [Effect-owned and Effect-free files](#effect-owned-and-effect-free-files) | None |
| `daoyuan-effect/no-promise-plumbing`: `new Promise`, `Promise.race`/`any`/`withResolvers`, and `.then`/`.catch`/`.finally` on anything but an `effect/*` module (`Effect.catch` stays). A Zod schema's `.catch(fallback)` stays; the `.catch` of an async parse (`userSchema.parseAsync(input).catch(report)`) does not. A code-splitting loader that picks one export, `dynamic(() => import('./Page').then((module) => module.Page))` or the same under `lazy`, stays: React and Next.js need its Promise | Effect-owned source | None |
| `daoyuan-effect/no-try-await`: a `try` whose block, `catch` or `finally` awaits outside the functions nested in it, and a `try` with a `catch` or `finally` around a `yield*` in an Effect generator (`Effect.gen`, `Effect.fn`), whose handlers never run when the step fails. A synchronous `try` (a parse with a fallback) and a native generator's `try` stay | Effect-owned source | None |
| `daoyuan-effect/no-async-outside-effect`: an `async` function anywhere but as the callback of `Effect.tryPromise` or `Effect.promise`, or as an export of a `'use server'` module, which Next.js requires to be async | Effect-owned source | None |

The first ratchets kept time off the platform globals and named every
swallowed failure. They could not see the rest of the decision: a `TimerPort`
is an ordinary object, so a poll written as `new Promise` around
`timers.setTimeout` passed, and a `catch` with any statement in it passed.
`no-timer-seam`, `no-promise-plumbing` and `no-try-await` close that gap.
They were counted against the same baselines while the workspaces migrated, so
the hand-written control flow that existed when they arrived could only shrink.
Every workspace has now [finished](#finished-migration), so they hold without a
baseline, beside `no-async-outside-effect`.

The rules live in `tooling/verification/effect-rules/oxlint-plugin.mjs` and,
for the `daoyuan-errors` rules, beside the other cause rules in
`tooling/verification/error-causes/eslint-plugin.mjs`. Both recognize Effect
calls through `tooling/verification/effect-rules/effect-bindings.mjs`. Their tests are
`tooling/verification/tests/lint-ratchets.test.ts`.

A comment does not exempt a failure swallowed without an answer. A deliberate
one keeps an `oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- <why
losing it is correct>` directive.
In Effect code the [guide](./effect.md#failures) asks for the reason as a
comment, so `explained-effect-discard` accepts a comment directly above the
discarding call, and a `catch` that answers with a fallback states in the block
what the fallback means. The rules see that a reason is there, never that it is
true: review reads it.

### Effect-owned and Effect-free files

The last four rules (`no-timer-seam`, `no-promise-plumbing`, `no-try-await`
and `no-async-outside-effect`) apply to the non-test source of every workspace
(the `no-raw-timers` scope, without benchmarks, `__fixtures__`, `__tests__` and
`testing` helpers, or Character Creator's test fixtures), except
`packages/effect-kit`, which is the boundary itself, and the Effect-free
files. A file is Effect-free when an entry closure that lists `effect` under
`forbiddenPackages` reaches it through value imports: a loader, a bridge
client, or a shared module one of their bundles loads. Such a file cannot
import Effect, so it keeps its `TimerPort`, Promises and `try` blocks.

The list is generated from the closures in each workspace's
`module-boundaries.ts` into
`tooling/verification/module-boundaries/effect-free-files.json`, which the
rules read. `pnpm validate:module-boundaries` fails when the list no longer
matches the closures; `pnpm validate:module-boundaries --write-effect-free`
rewrites it. Declaring an entry Effect-free is therefore a boundary change,
reviewed with its measured bundle size as the
[Effect guide](./effect.md#entries-that-stay-effect-free) asks, never a lint
exemption.

### Finished migration

Every workspace has finished the migration, so one override in
`.oxlintrc.json` holds `no-timer-seam`, `no-promise-plumbing` and
`no-try-await` with `["error", { "baseline": false }]` and adds
`no-async-outside-effect` over all Effect-owned source. Every site fails:
`pnpm lint:baseline --add` collects nothing for a scope held without a
baseline, so no baseline entry can let one back in, and a test fails when a
`lint-baseline.json` records one of these rules. `no-silent-swallow` and
`no-defect-as-failure` are finished the same way over all production code. A deliberate exception keeps
an `oxlint-disable-next-line <rule> -- <reason>` directive, which review reads.
The remaining exemptions are narrow:

- An export of a `'use server'` module stays `async`, as Next.js requires; its
  body returns `runPromise(...)`.
- Effect-free files, which an Effect-free entry closure reaches, keep their
  Promises (see above).
- Test support stays outside the scope: `*.test.*`, `*.spec.*`, benchmarks,
  `__fixtures__`, `__tests__` and `testing` helpers, and Character Creator's
  test fixtures.
- Script Review's Sandbox runner (`packages/script-review/src/sandbox/runner.ts`)
  is copied verbatim into a Sandbox image that installs no Effect, and an
  Effect-free entry closure cannot target it, so that workspace's
  `oxlint-overrides.json` switches the four rules off for that one file. A test
  fails when a workspace's overrides set these rules to anything but `off`, or
  for anything but named files.

The workspaces finished one at a time, each first holding the rules in its own
`oxlint-overrides.json`, and the notes below record what each kept on Promise
signatures for its callers. The first is `packages/tavern-runtime`: its
Effect-free files (the host-operations kernel and what the loaders bundle) keep
their Promises, as any Effect-free file does. `packages/registry` follows; the snapshot client and
what the preview Worker's byte acceptor bundles stay Effect-free the same way.
`packages/editor` finished next, one directory at a time: its server
directories first, then its authoring UI. It listed its directories in its
override until the last one finished, and then held its whole `src`.
`packages/publication`, `packages/validation` and `packages/review` follow, each
in one step; the Promise ports they declare for the Workshop App (persistence,
catalogs, cleanup, Workflow steps, review reads) stay Promise functions built
from their Effect operations until their callers move.
`tooling/daoyuan-ops-cli` follows in one step: an operation's `run` is an
Effect, and `step` from its kernel records an Effect as a step of the Promise
recorder `@daoyuan/cli` declares. The provisions Apps lend the CLI stay Promise
functions until their owners move.
`packages/workshop-governance` follows in one step too: its identity, access and
moderation ports (request identity, profile and operator actors, moderation
commands and persistence) stay Promise functions for the Workshop App, while
transactions run through `withLent` instead of a callback that returns
`runPromise`. `packages/workshop-administration` follows with it: its access
checks, cleanup operations and scheduled maintenance run on Effect behind the
same Promise ports, and its pages' request clients and actions still hand
Promises to SWR and React handlers.
`packages/search`, `packages/data`, `packages/card-data` and
`packages/wiki-authoring` follow, each in one step. Search providers, the
dataset reader, the CardManifest loader and the Wiki operations the Workshop
App calls keep their Promise signatures, built from Effect operations, until
the Wiki and Workshop Apps move; the generated CardManifest loaders reach the
default export through `defaultExportOf`, and a Workflow step runs its Effect
body under the step's signal.
`packages/assets` follows in one step: its operation factories, Drizzle
persistence ports, release-image OG preparation and image normalizer keep the
Promise shapes the Workshop App and Wiki authoring call, while the Editor,
Publication and Validation call its Draft and release reference writes as
Effects.
`packages/notifications` follows in one step: its Worker entry, administration
handlers and browser clients keep their Promise signatures for the Notification
Worker, the Workshop App and the Wiki, and run Effects inside.
`packages/applause` follows in one step: its Redis repository, ranking
snapshots and cache, HTTP handlers and client store keep their Promise ports for
the Wiki, while the CDN widget stays Effect-free.
`packages/script-review` follows in one step, except its Sandbox runner
(`src/sandbox`): the Sandbox image copies that Node script verbatim and installs
no Effect, so it stays exempt, as above. The analysis
core, its stages, persistence and report storage run on Effect behind the
Promise ports the Workshop App wires (stages, persistence, the Agent's RPC
methods), and each durable step runs its Effect body under the step's signal.
`packages/previewer` follows in one step: its preview session, Tavern bridge
and apply controller keep the Promise methods the Workshop App and React
handlers call, with Worker and bridge replies settled through Effect and every
deadline on the runner's clock; the preview and resolver Workers stay
Effect-free.
`packages/monitoring` follows in one step: the wrappers that observe a foreign
callback (invocations, failure phases, trace spans, entry points, the
readiness probe) keep their Promise signatures and run the callback as a port
step. The browser failure channel and Sentry delivery wait on the runner's
clock, and the consented Sentry loader stays Effect-free.
`packages/database` follows in one step: the database executor, the
transaction runner and the cleanup Outbox schedule, publish and reconcile on
Effect behind the Promise signatures the Workshop App and the finished
packages call.
`packages/agent-runtime` follows in one step: the Attempt Agent's workspace
and Workflow helpers, the conversation loop, the prompt deadline and the SDK
reads keep the Promise signatures that Agent subclasses, Workflows and the AI
SDK call, and run Effects inside.
`packages/rules` follows in one step: the `.dymod` archive build and read, and
the Tavern transport verifier, keep their Promise signatures for Workflows, the
Tavern runtime and the operator CLI, and release the ZIP reader with
`Effect.ensuring`.
`packages/publishing` follows in one step: the Markdown renderers, the Agent
knowledge search, its HTTP handlers and its browser client keep their Promise
signatures for the Wiki, and the WebMCP registration runs as a forked Effect.
`packages/http`, `packages/crypto`, `packages/redis` and `packages/auth`
finish together. The crypto key and signing helpers return Effects; the request
body readers, Redis store commands and Auth server verifiers run on Effect
behind the Promise exports that unmigrated Apps await, and each Wiki Auth entry
builds those exports from its Effect operations with `promiseFunction`. The
browser Auth facade keeps its Promise surface for React and the Workshop App,
with every step inside it running as an Effect.
`tooling/cli` follows in one step: its credential store, operator client,
target files, commands and Sentry release helpers run on Effect behind the
Promise functions the ops CLI and the Apps' build tooling call.
`packages/workshop-client` follows in one step: its data reads, mutations,
projection refreshes and auth checks run on Effect, while the functions and
hooks the Workshop App and Editor call keep their Promise signatures for SWR
and React handlers.
`packages/ui` follows in one step: grid reflow waits, resize cadence,
clipboard, image decode and diagnostics reporting run on Effect, with the
resize cadence on the caller's runner clock; the route failure reporting
contract its Apps implement stays Promise.
`apps/workshop` finishes one directory at a time, as `packages/editor` did:
its platform (`src/platform`) and the Proxy entry (`src/proxy.ts`) first. The
provider adapters, Workflow and Durable Object entries, Queue consumers and
Registry readers run on Effect behind the Promise signatures the Workers
runtime, the packages' ports and the App's routes call; the pre-hydration
Sentry loader keeps its one picked dynamic import under a reviewed directive.
Its App routes follow, which finishes `apps/workshop` (`src/**`): route
handlers, pages, layouts and their loaders run on Effect behind the Promise
signatures Next.js and the Worker entry call. A route core is one Effect that
`respondWorkshopRoute` runs and projects, so a stage's failure and a thrown
defect reach the area's projection alike; shared request parsing
(`parseWorkshopJson`, `readWorkshopRouteParameters`) yields Effects. Route
test helpers under `__tests__/` stay Promise, as test support does.
`apps/wiki` follows in one step. Its pages, layouts and route handlers are
plain functions that return `runPromise(...)`, and its server action stays an
async export whose body returns `runPromise(...)`. The catalog reads,
Dataset search, KV and catalog pointer providers, and the Worker entrypoints
run on Effect behind the Promise shapes that Next.js, the Workers runtime and
the packages' ports call; reads that a request shares (the request's catalog
loads, KV bulk entry reads, the search provider load) run once as a forked
fiber that every caller joins. The pre-hydration Sentry loader keeps its
dynamic import under a directive.
`tooling/dev`, `tooling/response-store`, `tooling/data-operations` and
`tooling/workers-builds` follow, each in one step. The development launchers
run their startup and teardown as Effects (`tooling/dev` holds every script in
the workspace, as it has no `src`); the Response Store inventory and
retirement return Effects that the operator CLI yields, over the Promise
bucket and deployment ports its Cloudflare client implements; the data
provisions and the Workers Builds artifact checks keep the Promise signatures
the CLI kernel and the Apps' build tooling call.
The small packages and Apps that remained finish together: `packages/sharing`,
`packages/domain`, `packages/cloudflare-waf`, `packages/blob`,
`packages/content`, `packages/modal`, `packages/i18n`, `packages/webmcp`,
`packages/cache`, `packages/wiki-observability`, `packages/character-creator`
(its test fixtures stay out, as test support does), `apps/scripts` and
`apps/check-ip`. Their exports keep the Promise signatures their callers await
(share links and landings, Dymod archive writes, Blob reads, WAF sync, WebMCP
registration, the runtime cache), with Effects inside; cover motions are
Effects their components fork, and the locale address settles on the caller's
runner clock instead of a `TimerPort`. The Scripts App's applause widget entry
bundles no Effect, so its one rejection handler stays under a directive.

### Baselines

The baselined rules accept the violations that existed when they were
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

A workspace's `oxlint-overrides.json` turns the rule off file by file, for code whose job is a
platform timer. A comment at each call says why. Add a file there only for that reason. Then run
`pnpm --filter <workspace> lint`.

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

## React Hooks patch

`patches/eslint-plugin-react-hooks@7.1.1.patch` sets `cloneInputAst: false` and
`code: false` in both development and production lint bundles. Each transform
receives a fresh, locally owned AST, and its output was discarded. Compiler
visitors and diagnostic events still run; only the unused clone and printed
Babel output are skipped. See [Babel's options](https://babeljs.io/docs/options#cloneinputast).
Remove this patch when the upstream lint path skips these same unused steps.

## Full smoke verification

`tooling/verification/tests/native-lint.smoke.test.ts` covers native,
residual and compiler integration contracts. The regular verification unit
suite excludes it, so `pnpm check` does not run it in CI. `pnpm verify:local`
runs `pnpm test:smoke:native-lint` as its final
step, serially after the other verification completes. The smoke command also
runs directly from the repository root through Turbo, with one task at a time.
Its cache inputs include the verification workspace, lint and compiler
configuration, workspace package manifests, dependency patches and the source
transit chains for E2E, Scripts, Wiki and Workshop. The lockfile and pinned tool
versions remain part of Turbo's dependency hashes. Temporary fixture files are
not cached as outputs.
Its real lint and compiler subprocesses and fixture lifetimes remain unchanged;
`TURBO_FORCE=true pnpm test:smoke:native-lint` forces execution.
