import type * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import { listen } from '@daoyuan/effect-kit/dom';
import { causeReport } from '@daoyuan/effect-kit/failure';
import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';

/**
 * One delayed action. Arming it again replaces the pending action; clearing it
 * or closing its lifetime interrupts the wait, so an action never runs after
 * its owner moved on.
 */
export type TimerSlot = Readonly<{
  arm(delay: Duration.Input, action: () => void): void;
  clear(): void;
}>;

/** How a waited-for result ended: with its value, with a failure, or not at all. */
type Settled<A> =
  | Readonly<{ kind: 'succeeded'; value: A }>
  | Readonly<{ kind: 'failed'; error: unknown }>;

/**
 * The lifetime of one imperative owner (a Tavern session, a connection
 * attempt): an Effect `Scope` that releases, in reverse order, everything
 * acquired in it, and interrupts every wait it started. The host's state
 * machine stays synchronous: waits run as fibers, but what follows a wait runs
 * only after its fiber ended, so an action may close the lifetime it belongs to.
 */
export type Lifetime = Readonly<{
  readonly closed: boolean;
  /** Runs `release` when the lifetime closes, at once if it already has. */
  defer(release: () => void): void;
  /** Creates a resource that is released when the lifetime closes. */
  acquire<A>(create: () => A, release: (resource: A) => void): A;
  listen<Event_ extends Event = Event>(
    target: EventTarget,
    type: string,
    handler: (event: Event_) => void,
    options?: AddEventListenerOptions,
  ): void;
  /** A timer slot of this lifetime; two concerns never share one. */
  slot(): TimerSlot;
  /**
   * Waits for `effect` and hands its outcome to `settle`, unless the lifetime
   * closed first; closing interrupts the wait (and aborts what it waits for).
   */
  await<A, E>(effect: Effect.Effect<A, E>, settle: (outcome: Settled<A>) => void): void;
  /** A nested lifetime that also ends when this one does. */
  child(): Lifetime;
  close(): void;
}>;

/** Raises a defect to the page's error handler, as an uncaught error in a timer callback did. */
export function reportDefect(error: unknown): void {
  if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
  else queueMicrotask(() => { throw error; });
}

function runAction(action: () => void): void {
  try {
    action();
  } catch (error) {
    reportDefect(error);
  }
}

function makeLifetime(runner: EffectRunner, scope: Scope.Closeable): Lifetime {
  let closed = false;
  const provide = <A>(effect: Effect.Effect<A, never, Scope.Scope>): A => runner.runSync(Scope.provide(effect, scope));

  const lifetime: Lifetime = {
    get closed() { return closed; },
    defer: (release) => {
      provide(Scope.addFinalizer(scope, Effect.sync(() => { runAction(release); })));
    },
    acquire: (create, release) => provide(Effect.acquireRelease(
      Effect.sync(create),
      (resource) => Effect.sync(() => { runAction(() => { release(resource); }); }),
    )),
    listen: (target, type, handler, options) => {
      provide(listen(target, type, handler, options));
    },
    slot: () => {
      const handle = provide(FiberHandle.make<void>());
      return {
        arm: (delay, action) => {
          const fiber = runner.runSync(FiberHandle.run(handle, Effect.sleep(delay)));
          // The handle forgets an ended fiber before this observer runs, so the
          // action may re-arm, clear or close without waiting on itself.
          fiber.addObserver((exit) => {
            if (Exit.isSuccess(exit)) runAction(action);
          });
        },
        clear: () => { runner.runSync(FiberHandle.clear(handle)); },
      };
    },
    await: (effect, settle) => {
      const handle = provide(FiberHandle.make<unknown, unknown>());
      const fiber = runner.runSync(FiberHandle.run(handle, effect));
      fiber.addObserver((exit) => {
        if (Exit.isSuccess(exit)) {
          runAction(() => { settle({ kind: 'succeeded', value: exit.value as never }); });
          return;
        }
        const report = causeReport(exit.cause);
        // Interruption means the lifetime moved on; there is nothing to settle.
        if (report.primary === undefined) return;
        const { error } = report.primary;
        runAction(() => { settle({ kind: 'failed', error }); });
      });
    },
    child: () => makeLifetime(runner, runner.runSync(Scope.fork(scope))),
    close: () => {
      if (closed) return;
      closed = true;
      // Every finalizer here is synchronous and every wait is suspended, so the
      // close completes before this returns; `fork` still reports a defect.
      fork(Scope.close(scope, Exit.void), { runner });
    },
  };
  return lifetime;
}

export function createLifetime(runner: EffectRunner): Lifetime {
  return makeLifetime(runner, Scope.makeUnsafe());
}
