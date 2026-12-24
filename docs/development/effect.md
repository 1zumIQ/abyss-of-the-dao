# Writing code with Effect

The [decision](../decisions/2026-12-09-effect-for-time-lifecycle-and-failure.md)
says why Effect owns time, lifecycle and failure here. This guide says how to
write that code. The repository pins Effect 4; its API differs from Effect 3
in most names, so read the installed package, not memory or the web:

- `node_modules/effect/ai-docs/src/**`: maintained examples for basics,
  errors, resources, schedules, `ManagedRuntime` and testing.
- `node_modules/effect/dist/<Module>.d.ts`: every signature with its
  documentation.

Names that changed from Effect 3: `Effect.callback` (was `async`),
`Effect.forkChild` (was `fork`), `Effect.catch` (was `catchAll`),
`Context.Service` (was `Context.Tag`), and `TestClock` lives in
`effect/testing/TestClock`.

## Imports

Import one module per line, by subpath:

```ts
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
```

Never `from 'effect'`. The barrel defeats tree-shaking: the same browser
program is 45 kB gzip through it and 18 kB through subpaths.

## Where Effect goes

Keep the public API of an owner (a class, a store, a hook, a route handler)
and move its insides. Callers that are not Effect code keep calling methods
and awaiting Promises.

- **Core:** operations are Effects. Define each with
  `Effect.fn('<owner>.<operation>')`; the name is what a report shows, so it
  is a stable single-token label such as `tavern.offer` or
  `registry.read-lease`.
- **Edge:** the owner runs its core through `@daoyuan/effect-kit/run`:
  `runPromise` where a caller awaits, `fork` for background work. Nothing else
  calls `Effect.run*`.
- **Next.js entries:** a page, layout, `generateMetadata` or route handler is a
  plain function that returns `runPromise(...)`; React and Next.js await it,
  and `notFound()` or `redirect()` thrown inside still reaches the framework
  as raised. A `'use server'` action must stay an `async` function, so its
  body only returns `runPromise(...)`.
- **Not Effect:** pure functions, Zod decoding, React rendering, SWR reads,
  SQL and animation frames. A synchronous function that needs the time takes
  `now` as an argument.

Promise ports (providers, stores, Drizzle queries) enter and leave Effect
through `@daoyuan/effect-kit/ports`: `portStep` and `awaitPort` take a call
as one step whose rejection stays the failure as raised, `onDatabase`,
`inTransaction` and `withLent` run an Effect inside a callback that lends a
database or transaction, and `promiseFunction` implements a port's Promise
method with an Effect operation.

An owner takes its runner as an option, defaulting to `liveRunner`:

```ts
export function createSession({ runner = liveRunner }: { runner?: EffectRunner } = {}) { … }
```

That option is the whole test seam for time.

## Time

| Instead of | Write |
| --- | --- |
| `setTimeout(fn, ms)` to do something later | `Effect.sleep(ms)` then the work, forked into the owner's scope |
| A timer raced against work | `Effect.timeoutOrElse`, failing with a tagged error that names the stage |
| A `while` loop with a sleep | `Effect.repeat` or `Effect.retry` with a `Schedule` |
| Hand-computed backoff and jitter | `Schedule.exponential(…)` with `Schedule.jittered` |
| `setInterval` | `Effect.repeat(work, Schedule.spaced(…))` |
| `Date.now()` in an Effect | `Clock.currentTimeMillis` |
| `performance.now()` for elapsed time | `Clock.monotonicTimeNanos`, or `Effect.timed`; `Clock.currentTimeNanos` follows the wall clock |
| `setTimeout(fn, 0)` to run in a later task | `timerSleep(0)` from `@daoyuan/effect-kit/timers`; `Effect.sleep(0)` only yields |

A migrated module contains no `setTimeout`, `setInterval`, `clearTimeout` or
`AbortSignal.timeout`.

A request deadline covers the whole exchange, reading the body included: put
the `fetch` and the `response.json()` or `text()` inside the one timed
`Effect.tryPromise`, so the timeout interrupts both and its signal aborts the
body. A deadline that ends when the headers arrive leaves a stalled body
waiting forever.

An exchange of several steps (a `fetch`, a status check, then the body) takes
one signal for all of them from `withExchangeSignal((signal) => …)` in
`@daoyuan/effect-kit/ports`, with the timeout around it. Work that also
settles state a signal does not cover, such as a transaction beside a storage
call, must not be interrupted: `withDeadlineSignal(duration, expired, (signal)
=> …)` aborts its platform calls at the deadline and awaits the work.

## Lifetimes

Give every owner one `Scope` for its lifetime and acquire everything in it.

- **Resources** (an iframe, a `MessageChannel`, an observer, a patched host
  function): `Effect.acquireRelease`. For event listeners use `listen` from
  `@daoyuan/effect-kit/dom`.
- **One timer slot** (a deadline, a retry): a `FiberHandle`. Running a new
  fiber in it interrupts the old one. Two concerns never share a handle.
- **Keyed work** (one request per ID): a `FiberMap`. **Unbounded work:** a
  `FiberSet`.
- **A nested lifetime** (a connection attempt inside a session): a child
  scope from `Scope.fork`, closed when the attempt ends.
- **Dispose** is `Scope.close(scope, Exit.void)`. It interrupts every fiber
  and runs every finalizer in reverse order; await it where the caller must
  know teardown finished.

An owner whose state machine must stay synchronous (a class with callbacks, a
store, a host session) takes a `Lifetime` from
`createLifetime(runner)` in `@daoyuan/effect-kit/lifetime` instead of
holding the scope itself. It is the same scope behind synchronous methods:
`slot()` for one delayed action (`arm`, `clear`, `armed`), `listen`,
`acquire` and `defer` for resources, `await(effect, settle)` for a wait
whose outcome the owner handles in a callback, `child()` for a nested
lifetime and `close()`. Nothing starts in a closed lifetime, and an action
never runs after its lifetime closed or its slot was cleared.

When such an owner drives an Effect-free module that takes a `TimerPort`,
hand it `runnerTimers(runner)` from `@daoyuan/effect-kit/timers`, so one
clock moves both.

Cancellation is interruption. Pass the `AbortSignal` that `Effect.tryPromise`
and `Effect.callback` hand you to platform APIs such as `fetch`; do not
create an `AbortController` to cancel your own work. Work that must stop when
a caller's signal aborts runs in `untilAborted(effect, signal)` from
`@daoyuan/effect-kit/dom`. Work that must not be torn (a host write that
cannot be undone) is `Effect.uninterruptible`, with a deadline that reports
the outcome as unknown instead of abandoning it silently.

## Failures

- **Declare them.** A failure a caller can act on is a tagged error in the
  error channel:

  ```ts
  export class HandshakeTimedOut extends Data.TaggedError('HandshakeTimedOut')<{
    readonly stage: 'frame-loading' | 'frame-startup' | 'handshake';
    readonly cause?: unknown;
  }> {}
  ```

  Keep an existing error class when callers or wire codes depend on it; give
  it a `_tag` so `Effect.catchTag` can select it.
- **An outcome is a value; an exception to it is a failure.** When every caller
  must branch on a result (a validation report, a conflict with the current
  state, `null` for a release the Registry does not offer), return it in a
  success union, which cannot be skipped. When most callers stop there and only
  some recover (an unavailable store, a refused lookup), fail with it.
- **Keep the cause.** A mapping wraps: `Effect.mapError((cause) => new
  ReadFailed({ reason: 'lease-expired', cause }))`. It names the specific
  check or reason that failed. It never replaces a typed failure with a
  generic code.
- **Do not catch what you cannot handle.** `Effect.catchTag` selects the
  failures a function recovers from; the rest stay in its type. A bug is a
  defect: let it propagate to the boundary, which reports it.
- **Never retry a defect.** A capability decides which of its declared
  failures are worth a retry; a defect no classifier recognizes is terminal,
  because running the work again fails the same way. A step that settles
  every failure inside Effect, such as a Queue delivery that records a
  terminal failure or redelivers, wraps its work in `failWithRecordedDefects`
  from `@daoyuan/effect-kit/failure` instead of `Effect.catchDefect(Effect.fail)`:
  the defect becomes a failure of the same value, and `readFailureKind` from
  `@daoyuan/effect-kit/failure-run` still says it was a defect. A step that
  returns a Promise leaves through `runPromise`, which records the same.
  A UI step that shows its failure and rejects nothing uses
  `failWithRaisedDefects` from `@daoyuan/effect-kit/run`, which also raises the
  defect to the page's uncaught-error reporter.
- **Never drop a failure quietly.** `Effect.ignore`, an empty `catch` and
  `.catch(() => undefined)` need a comment that says why losing this failure
  is correct. Prefer logging it at the level it deserves.
- **Wrap foreign code once.** `Effect.tryPromise({ try, catch })` at the call
  to a platform or library API, with `catch` producing the tagged error.
- **Declare what a port fails with.** `portStep(call, declare)` from
  `@daoyuan/effect-kit/ports` types a Promise port's failure. `declare`
  receives the value as raised and returns the failure it stands for, or
  `undefined` for one it does not recognize, which stays a defect:

  ```ts
  portStep(() => store.get(key), (cause) => new StoreUnavailable({ cause }));
  portStep(() => loadSnapshot(), (raised) => (
    raised instanceof SnapshotReadError ? raised : undefined
  ));
  ```

  `declareFailures(step, declare)` does the same for any other step whose
  failure is `unknown`, such as a transaction or an `Effect.try`. Call
  `portStep` without `declare` only where nothing can be said about the
  failure, and never cast its type.
- **Do not turn defects into failures.** `Effect.catchDefect(Effect.fail)` makes
  a bug look like a refusal to every recovery and retry after it. Raise the
  refusal with `yield* Effect.fail(…)`, or enter the helper that throws it
  through `Effect.try` or `portStep`. Lint counts the sites left.
- **Interruption is not a failure.** Do not report it, and do not convert it
  into one.

At the boundary, `runPromise` rejects with the failure as raised, so existing
`instanceof` checks, `code` fields and cause chains keep working. `runPromise`,
`fork` and `Lifetime.await` keep the same facts with it, which
`@daoyuan/effect-kit/failure-run` reads for the report: its span names, whether
it was declared, and the run's other failures. `fork` raises each failure of a
run it was not given a handler for, the declared one and a finalizer's alike;
`raiseDefects` raises only the defects, for work whose joiners handle its
declared failures. That module and `reportDefect` in
`@daoyuan/effect-kit/defect` import nothing, so a reporter in an Effect-free
entry can use them. The [failure reporting contract](../decisions/2026-12-08-failure-reporting-contract.md)
still decides IDs, tags and what is sent.

### Error types of a capability

A capability's exported operations declare their error union, and an Effect
that calls one declares the failures it leaves. A failure added to the union is
then a type error in every consumer until it is handled or declared. The
Registry's ReleaseDocument read is the model:
`MaterializedReleaseDocumentFailure` in
`packages/registry/src/server/materialized/release-document.ts`, recovered with
`Effect.catchTags` in Workshop's `readWorkshopReleaseDocument`.

Its refusals are subclasses of an error class callers already match by
`instanceof` and `code`, with a `_tag` added for `catchTags`. An error nothing
dispatches on keeps its class without one, because the tag also names the
failure in reports.

Lint cannot see an inferred type, so review checks these in a change to an
exported operation:

- `Effect.Error<ReturnType<typeof operation>>` is a union of errors, not
  `unknown`. One `portStep` without `declare` makes the whole union `unknown`.
- Each member is one some caller can act on. The rest are defects.
- A consumer's return type is written out, not inferred, so it states what the
  consumer leaves.

## React

A component's timed work runs in `useScopedEffect` from
`@daoyuan/effect-kit/react`. Unmounting or a changed dependency interrupts it:

```tsx
useScopedEffect(
  () => Effect.sleep('2 seconds').pipe(Effect.andThen(save(draft))),
  [draft, save],
);
```

`make` returns `undefined` when there is nothing to run for the current
dependencies. One delayed action (a label that resets, a press-and-hold
delay) is a `useTimerSlot()` from the same entry: arm it in an event handler,
and unmounting clears it.

A store or controller that outlives one component is an owner as above; it
takes the runner from `useEffectRunner()` when a component creates it.

## Entries that stay Effect-free

Loaders and bridge clients whose bundle is a few kilobytes do not import
Effect. They take a `TimerPort` from
`@daoyuan/effect-kit/timer-port`, defaulting to `systemTimers`, and their
`module-boundaries.ts` entry closure lists `effect` under `forbiddenPackages`.
Code that arms a timer in another realm (a host page, a display window)
defaults to `windowTimers(thatWindow)` from the same entry, so the timer lives
and dies with the window it belongs to.
Add `effect` to an entry's `forbiddenPackages` only with a measured bundle size.

Effect code that calls such a module, or a host page's functions, enters it
through one small helper per kind of call instead of `try`/`await`. The Tavern
runtime's `src/shared/host-effect.ts` is the model: `hostCall` turns a
Promise-returning host call into an Effect whose failure stays as raised,
`kernelTask` hands an Effect to a kernel function that takes a Promise
callback, and `thrownAsFailure` keeps a host helper's thrown refusal a
failure rather than a defect. A port between an Effect owner and such a host
(the SillyTavern adapter) returns Effects; its test doubles build them with
`Effect.tryPromise`, as `src/shared/__fixtures__/from-async.ts` does.

## Tests

Follow the [test-writing rules](./writing-tests.md). For time:

- **Effect code:** `it.effect` from `@effect/vitest`. Fork the work, move the
  clock with `TestClock.adjust`, assert the outcome.
- **An owner behind a runner:** `makeTestRunner()` from
  `@daoyuan/effect-kit/testing`. Pass `test.runner` to the owner, `await
  test.advance('5 seconds')`, assert, and `await test.dispose()` at the end.
- **A React tree:** `installEffectTestClock()` from
  `@daoyuan/effect-kit/testing/react`, once per test file. It gives each test
  a fresh clock, a `Provider` to wrap the tree in and an `advance` that runs
  inside `act`, and it unmounts the tree before it disposes the clock.
- **A sleep that starts after a Promise** (a retry after a failed request):
  `advance` moves only sleeps that already started, so wait for the sleep
  first: `await test.advance(await test.nextWakeUp())`.
- **Nothing left behind:** after the owner stops, `test.pendingSleeps()` is
  `0` when it cancelled every deadline and retry it had started.
- **An Effect-free entry:** `createVirtualTimers()` from
  `@daoyuan/effect-kit/testing/virtual-timers`; `timers.advance(ms)` is
  synchronous.

`packages/effect-kit/src/run.test.ts`, `lifetime.test.ts` and `react.test.tsx`
are the models.

Tests that still patch timers keep passing against migrated code, because
the live clock runs on the global `setTimeout` they fake. Passing is not the
migration: move the test to a runner, and lint counts the ones left.

A unit test never installs `vi.useFakeTimers`, calls `vi.setSystemTime`,
sleeps on the real clock, loops over `await Promise.resolve()`, or reads
`vi.getTimerCount()`. Wait for what the code does (a resolved call, an
emitted event, a state a person sees), not for time to pass. A test that
still needs one of these names the third-party timer that forces it, in a
comment.

## Lint

Lint keeps finished work finished; [native linting](./native-linting.md#effect-migration-ratchets)
lists the rules and their baselines.

## Checks

A workspace that adds Effect declares `effect: catalog:` in its own
`package.json` (and `@effect/vitest` as a development dependency when its
tests use `it.effect`), then runs the rows of
[checks by change](./verification.md#checks-by-change) that apply, including
`pnpm validate:unused` and, for a Scripts bundle, a before-and-after size of
the built artifact.
