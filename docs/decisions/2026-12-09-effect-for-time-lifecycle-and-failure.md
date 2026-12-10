# ADR: Effect for time, lifecycle and failure

> Status: Accepted. The foundation (`@daoyuan/effect-kit`, the catalog pins and
> the [development guide](../development/effect.md)) is implemented. The
> migration proceeds by workspace in the waves listed under "Migration".
>
> Date: 2026-12-09
>
> Builds on: the [failure reporting contract](./2026-12-08-failure-reporting-contract.md),
> which stays the authority for failure IDs, tags and reporting rules.

## Context

Three problems share one cause: time, cancellation and failure are handled by
hand in every module that needs them. A survey of the repository in December
2026 measured the result.

- **Time is a global in tests.** 116 unit test files install
  `vi.useFakeTimers()`, with about 1,000 call sites. Fake timers patch the
  realm's timer functions, so they interleave with real promises, React
  Testing Library polling, `fake-indexeddb`, `MessageChannel` and user-event.
  The tests compensate: `flushMicrotasks()` (50 awaited ticks) runs 158 times
  in the Auth facade tests; `vi.getTimerCount()` stands in for readiness;
  `shouldAdvanceTime` mixes both clocks; several files install fake timers
  more often than they restore them. About 25 unit tests wait on the real
  clock (up to 1,100 ms), and two poll `setImmediate` for up to 10 s.
- **Lifecycles are kept by convention.** `tavern-runtime`'s session keeps one
  `retryTimer` and one `deadlineTimer` for three state machines, and five code
  paths must each remember to clear them. `owner-bridge` polls every 100 ms for
  up to 30 s with no way to cancel it. The notification channel clears eight
  timers by hand. Every retry loop in the repository is hand-rolled, and there
  are six separate injected-timer interfaces.
- **Failures lose their type at boundaries.** The reporting contract of
  2026-12-08 fixed IDs, tags and cause chains, and found that most incidents
  were still not pinpointed from telemetry. The remaining gaps are structural:
  about 270 `catch` clauses and `.catch(() => undefined)` handlers swallow a
  failure without a lint to see them; an unmapped failure falls back to a
  generic code; a reporter that was never installed returns `undefined` and the
  failure disappears; nothing in a type says whether a function can fail, with
  what, or whether a rejection is expected or a bug.

## Decision

Effect 4 is the repository's mechanism for **time**, **lifecycle and
cancellation**, and **failure typing**. It is not a rewrite: an owner keeps
its public API, and Effect runs inside it.

1. **Time comes from Effect's `Clock`.** Migrated code sleeps, times out and
   retries with `Effect.sleep`, `Effect.timeout*` and `Schedule`. Tests move
   time with `TestClock`. `vi.useFakeTimers`, `vi.setSystemTime` and waits on
   the real clock leave the unit suites, and lint keeps them out of every
   workspace that has finished.
2. **A lifetime is a `Scope`.** Whatever an owner acquires (an iframe, a
   message port, a listener, an observer, a background loop) is acquired in
   its scope, and closing the scope releases all of it in reverse order. A
   timer slot is a `FiberHandle`: arming it again interrupts the previous
   timer, so "forgot to clear" cannot be written. Cancellation is fiber
   interruption; an `AbortSignal` exists only where a platform API takes one.
3. **Failures are typed, and nothing fails silently.** A function's declared
   failures are tagged errors in its Effect error channel, each with its
   `cause`. Anything undeclared is a defect and is always reported.
   Interruption is neither. Dropping a failure is an explicit, reviewed
   `Effect.ignore` with the reason beside it. Background work started with
   the kit's `fork` raises an unhandled failure as an uncaught error.
4. **Reports name the failed work from the code's own structure.** Operations
   are defined with `Effect.fn('<owner>.<operation>')`. A failure carries the
   names of the spans around it, and the reporting boundary derives
   `daoyuan.operation` and `daoyuan.stage` from them when the owner supplied
   none. This replaces hand-forwarded phase facts for migrated code; it does
   not change the tag vocabulary.
5. **Effect meets the rest of the code at a small number of boundaries.**
   `runPromise` and `fork` from `@daoyuan/effect-kit/run` are the only ways
   out of Effect into Promise or callback code. They keep the failure's
   identity, its span names and the platform's abort semantics.
6. **Entries that cannot afford Effect do not load it.** Effect adds about
   18 kB gzip to a browser bundle (measured: Scope, fibers, `Schedule`,
   tagged errors, subpath imports). That is under 6% of the Workshop
   controller and unacceptable for the 4.5 kB Term Widget loader. Loaders and
   bridge clients stay Effect-free, take a `TimerPort`, and their entry
   closures forbid the `effect` package.
7. **Subpath imports only.** `import * as Effect from 'effect/Effect'`, never
   `from 'effect'`: the barrel costs 45 kB gzip for the same program.

Rules 1–5 are implemented in `@daoyuan/effect-kit` and covered by its tests.
Rule 6 is enforced per entry in `module-boundaries.ts`. Rules 1, 3 and 7 are
enforced by lint as each workspace finishes.

## What stays outside Effect

- **Wire and storage contracts.** Boundary data is decoded with Zod, as the
  [contribution guide](../../CONTRIBUTING.md#data-and-production-compatibility)
  requires. Effect's `Schema` is not adopted; shipped envelopes do not change.
- **Pure functions.** A function that cannot wait, fail in a declared way or
  hold a resource stays a function. A synchronous function that needs the time
  takes `now` as an argument, as about 60 modules already do.
- **Rendering.** React components, SWR reads, CSS transitions and
  `requestAnimationFrame` stay as they are. A component's timed work (a
  debounce, a poll, a reset delay) moves into `useScopedEffect`.
- **SQL.** Drizzle queries and transactions keep their mechanisms; their
  callers map failures at the capability boundary.
- **The global test timeout.** `testTimeout` stays at 30 s: it covers a loaded
  machine during the root check, not a wait. The goal is that no unit test's
  duration depends on the clock.

## Consequences

- Effect becomes a production dependency of every runtime: Workers, both
  browsers and the Tavern controller. It is pinned exactly, with
  `@effect/vitest` on the same release.
- `tsrs` checks Effect's types, and `@effect/vitest` 4 runs on Vitest 5; both
  were verified with the foundation.
- A migrated module's tests no longer share a patched global, so they cannot
  leak timers into each other, and a test that needs 20 s of timeout runs in
  the time its assertions take.
- The six injected-timer interfaces (`AuthClockPort`, `TimeoutScheduler`,
  `ApplauseClientEnvironment`'s timers, `WorkshopPreviewWorkerTimer` and the
  background-scheduler types) collapse into `Clock` or, for Effect-free
  entries, `TimerPort`.
- The Tavern host-operations kernel keeps its entry closure: it stays
  Effect-free so the Term Widget loader does. Its scope tree and deadlines
  remain hand-built and move to `TimerPort`.
- Shipped behavior does not change: URLs, wire formats, cross-realm messages,
  durable browser values and the Scripts release contract are untouched.

## Migration

Each workstream owns whole workspaces, so two never edit one file. A
workstream is done when its workspaces have no fake timers and no real waits
in unit tests, their timer and lifecycle code follows rule 2, and their
boundaries follow rules 3–5.

**Wave 1** exercises every part of the foundation on the hardest cases:

| Workstream | Workspaces |
| --- | --- |
| Tavern runtime | `packages/tavern-runtime`, `apps/scripts` |
| Browser clients | `packages/auth`, `packages/applause`, `packages/notifications`, `apps/notification-worker`, `packages/redis`, `packages/sharing` |
| Authoring and review | `packages/editor`, `packages/review`, `packages/script-review`, `packages/validation`, `packages/agent-runtime`, `packages/workshop-administration`, `packages/workshop-governance`, `packages/release-presentation` |
| Reporting core | `packages/monitoring`, `packages/workshop-observability`, `packages/wiki-observability`, `packages/ip-badge`, `apps/check-ip`, and the Worker entry and platform code of both apps (`src/platform`, `src/app/cloudflare-worker.ts`) |
| Tooling and lint | `tooling/*`, `packages/config` |

**Wave 2** starts from the merged result of wave 1:

| Workstream | Workspaces |
| --- | --- |
| Workshop consumer client | `packages/previewer`, `packages/registry`, `packages/workshop-client` |
| Widgets and shared UI | `packages/embed`, `packages/modal`, `packages/terms-widget`, `packages/character-creator`, `packages/term-popover`, `packages/ui`, `packages/webmcp`, `packages/i18n` |
| Workshop server | `apps/workshop/src/app`, `packages/publication`, `packages/assets`, `packages/blob`, `packages/database`, `packages/wiki-authoring`, `packages/cache` |
| Wiki | `apps/wiki/src/app`, `apps/wiki/src/features`, `apps/wiki/src/shared`, `packages/publishing`, `packages/search`, `packages/data`, `packages/card-data`, `packages/content` |

## State after wave 2

Both waves are merged. What the lint ratchets still count is what is left:

- **Raw timers.** `daoyuan-effect/no-raw-timers` now covers the source of
  every workspace. Nine files are exempt by name; three of them still hold a
  raw deadline or timer type to move
  ([the list](../development/native-linting.md#where-no-raw-timers-applies)).
- **Patched time in tests.** Twelve test files still patch time. Six do it
  because a third-party library reads the platform clock and takes none: Base
  UI's toast expiry, node-postgres's connect and query timeouts, PGlite's
  `clock_timestamp()`, the Upstash rate limiter's window arithmetic and
  vinext's response store. A comment at each site names the library. The
  other six pin `Date.now()` or `performance.now()` for our own code that
  reads the wall clock directly (the editor upload client, the validation
  workflow start, the two failure-phase timers, the Registry download-step
  timer and the Wiki response-store transport); those reads move to `Clock`.
  No test fakes timers for our own code, no unit test sleeps in real time,
  and the `flushPendingUpdates` helper is gone.
- **Swallowed failures.** `daoyuan-errors/no-silent-swallow` still accepts 144
  sites in 89 files, most of them in `packages/tavern-runtime`,
  `packages/editor`, `packages/auth` and `packages/applause`. Each one either
  gains a report or a comment that says why losing the failure is correct.
  This is the remaining work of rule 3.

## Wave 3

Wave 3 clears what the state above lists. Each swallowed failure is decided
one at a time: a failure someone would need in order to diagnose a production
problem is reported with the operation it interrupted, through the
workspace's existing reporter and with the fingerprints of existing issues
unchanged; a failure that is an expected outcome keeps its handling and gains
the directive that says why losing it is correct. A workstream is done when
its workspaces have no `no-silent-swallow` baseline left and no test pins our
own clock.

| Workstream | Workspaces | Also |
| --- | --- | --- |
| Tavern runtime | `packages/tavern-runtime`, `apps/scripts` | The release-catalog test's 60 s budget |
| Browser clients | `packages/auth`, `packages/applause`, `packages/notifications` | The Applause timer handle type |
| Authoring and review | `packages/editor`, `packages/script-review`, `packages/agent-runtime`, `packages/validation`, `packages/review`, `packages/workshop-administration`, `packages/domain`, `packages/rules`, `packages/rule-engine`, `packages/http` | The editor and validation wall-clock reads |
| Reporting core and tooling | `packages/monitoring`, `packages/workshop-observability`, `packages/wiki-observability`, `packages/config`, `apps/wiki`, `apps/workshop`, `packages/registry` (download-step timer only), `tooling/*` | The failure-phase span as the active trace span, the two raw fetch deadlines, the ops CLI watch helper |
