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
- **Not Effect:** pure functions, Zod decoding, React rendering, SWR reads,
  SQL and animation frames. A synchronous function that needs the time takes
  `now` as an argument.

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
| `performance.now()` for elapsed time | `Clock.currentTimeNanos`, or `Effect.timed` |

A migrated module contains no `setTimeout`, `setInterval`, `clearTimeout` or
`AbortSignal.timeout`.

A request deadline covers the whole exchange, reading the body included: put
the `fetch` and the `response.json()` or `text()` inside the one timed
`Effect.tryPromise`, so the timeout interrupts both and its signal aborts the
body. A deadline that ends when the headers arrive leaves a stalled body
waiting forever.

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

Cancellation is interruption. Pass the `AbortSignal` that `Effect.tryPromise`
and `Effect.callback` hand you to platform APIs such as `fetch`; do not
create an `AbortController` to cancel your own work. Work that must not be
torn (a host write that cannot be undone) is `Effect.uninterruptible`, with a
deadline that reports the outcome as unknown instead of abandoning it
silently.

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
- **Keep the cause.** A mapping wraps: `Effect.mapError((cause) => new
  ReadFailed({ reason: 'lease-expired', cause }))`. It names the specific
  check or reason that failed. It never replaces a typed failure with a
  generic code.
- **Do not catch what you cannot handle.** `Effect.catchTag` selects the
  failures a function recovers from; the rest stay in its type. A bug is a
  defect: let it propagate to the boundary, which reports it.
- **Never drop a failure quietly.** `Effect.ignore`, an empty `catch` and
  `.catch(() => undefined)` need a comment that says why losing this failure
  is correct. Prefer logging it at the level it deserves.
- **Wrap foreign code once.** `Effect.tryPromise({ try, catch })` at the call
  to a platform or library API, with `catch` producing the tagged error.
- **Interruption is not a failure.** Do not report it, and do not convert it
  into one.

At the boundary, `runPromise` rejects with the failure as raised, so existing
`instanceof` checks, `code` fields and cause chains keep working, and
`readFailureSpans(error)` from `@daoyuan/effect-kit/failure` returns the span
names for the report. The [failure reporting contract](../decisions/2026-12-08-failure-reporting-contract.md)
still decides IDs, tags and what is sent.

## React

A component's timed work runs in `useScopedEffect` from
`@daoyuan/effect-kit/react`. Unmounting or a changed dependency interrupts it:

```tsx
useScopedEffect(
  () => Effect.sleep('2 seconds').pipe(Effect.andThen(save(draft))),
  [draft, save],
);
```

A store or controller that outlives one component is an owner as above; it
takes the runner from `useEffectRunner()` when a component creates it.

## Entries that stay Effect-free

Loaders and bridge clients whose bundle is a few kilobytes do not import
Effect. Today: the Term Widget loader and the Tavern host-operations kernel it
loads, and the Sentry bridge client. They take a `TimerPort` from
`@daoyuan/effect-kit/timer-port`, defaulting to `systemTimers`, and their
`module-boundaries.ts` entry closure lists `effect` under `forbiddenPackages`.
Add an entry to this list only with a measured bundle size.

## Tests

Follow the [test-writing rules](./writing-tests.md). For time:

- **Effect code:** `it.effect` from `@effect/vitest`. Fork the work, move the
  clock with `TestClock.adjust`, assert the outcome.
- **An owner behind a runner:** `makeTestRunner()` from
  `@daoyuan/effect-kit/testing`. Pass `test.runner` to the owner, `await
  test.advance('5 seconds')`, assert, and `await test.dispose()` at the end.
  In component tests wrap the tree in `EffectRunnerProvider` and advance
  inside `act`.
- **An Effect-free entry:** `createVirtualTimers()` from
  `@daoyuan/effect-kit/testing/virtual-timers`; `timers.advance(ms)` is
  synchronous.

`packages/effect-kit/src/run.test.ts` and `react.test.tsx` are the models.

A unit test never installs `vi.useFakeTimers`, calls `vi.setSystemTime`,
sleeps on the real clock, loops over `await Promise.resolve()`, or reads
`vi.getTimerCount()`. Wait for what the code does (a resolved call, an
emitted event, a state a person sees), not for time to pass. A test that
still needs one of these names the third-party timer that forces it, in a
comment.

## Lint

Lint keeps finished work finished ([native linting](./native-linting.md#effect-migration-ratchets)
has the details):

- `daoyuan-effect/no-barrel-import`: never `from 'effect'`, in any file.
- `daoyuan-effect/run-through-kit`: no `Effect.run*` or `ManagedRuntime`
  outside the kit and tests.
- `daoyuan-effect/no-patched-time`: no Vitest fake timers or `vi.setSystemTime`.
- `daoyuan-errors/no-silent-swallow`: no empty or comment-only `catch`, no
  rejection handler that returns nothing, in production code.
- `daoyuan-errors/explained-effect-discard`: `Effect.ignore`, or a `catch*`
  handler that only returns `Effect.void`, needs a comment directly above it
  saying why losing the failure is correct.
- `daoyuan-effect/no-raw-timers`: no platform timers in a workspace that has
  opted in.

The fake-timer and swallow rules accept each workspace's existing violations,
counted in its `lint-baseline.json`. When you remove violations, run
`pnpm lint:baseline` to lower the counts; lint fails until you do. When a
workspace has no raw timers left, add it to the `no-raw-timers` override in
`.oxlintrc.json`.

## Checks

A workspace that adds Effect declares `effect: catalog:` in its own
`package.json` (and `@effect/vitest` as a development dependency when its
tests use `it.effect`), then runs the rows of
[checks by change](../../README.md#checks-by-change) that apply, including
`pnpm validate:unused` and, for a Scripts bundle, a before-and-after size of
the built artifact.
