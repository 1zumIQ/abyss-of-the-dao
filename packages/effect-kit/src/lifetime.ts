import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import type * as Fiber from 'effect/Fiber';
import * as FiberHandle from 'effect/FiberHandle';
import * as Scope from 'effect/Scope';

import { reportDefect } from '@daoyuan/effect-kit/defect';
import { listen } from '@daoyuan/effect-kit/dom';
import { causeReport, recordReport } from '@daoyuan/effect-kit/failure';
import { fork, type EffectRunner } from '@daoyuan/effect-kit/run';
import { timerSleep } from '@daoyuan/effect-kit/timers';

/**
 * One delayed action. Arming it again replaces the pending action; clearing it
 * or closing its lifetime interrupts the wait, so an action never runs after
 * its owner moved on. Arming a slot of a closed lifetime does nothing. A zero
 * delay still waits for a later task; an action never runs inside `arm`.
 */
export type TimerSlot = Readonly<{
  /** Whether an action is waiting to run. */
  readonly armed: boolean;
  arm(delay: Duration.Input, action: () => void): void;
  clear(): void;
}>;

/** How a waited-for result ended: with its value, with a failure, or not at all. */
type Settled<A> =
  | Readonly<{ kind: 'succeeded'; value: A }>
  | Readonly<{ kind: 'failed'; error: unknown }>;

/**
 * The lifetime of one imperative owner (a session, a connection attempt, a
 * store): an Effect `Scope` that releases, in reverse order, everything
 * acquired in it, and interrupts every wait it started. The owner's state
 * machine stays synchronous: waits run as fibers, but what follows a wait runs
 * only after its fiber ended, so an action may close the lifetime it belongs to.
 * Once the lifetime (or an ancestor) has closed, nothing new starts in it.
 */
export type Lifetime = Readonly<{
  /** Whether this lifetime or one it is nested in has closed. */
  readonly closed: boolean;
  /** Runs `release` when the lifetime closes, at once if it already has. */
  defer(release: () => void): void;
  /** Creates a resource that is released when the lifetime closes, at once if it already has. */
  acquire<A>(create: () => A, release: (resource: A) => void): A;
  /** Listens until the lifetime closes; a closed lifetime adds no listener. */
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
   * A failure reaches `settle` as raised, with the facts `runPromise` keeps.
   * A closed lifetime does not start it.
   */
  await<A, E>(effect: Effect.Effect<A, E>, settle: (outcome: Settled<A>) => void): void;
  /** A nested lifetime that also ends when this one does. */
  child(): Lifetime;
  close(): void;
}>;

function runAction(action: () => void): void {
  try {
    action();
  } catch (error) {
    reportDefect(error);
  }
}

const closedSlot: TimerSlot = { armed: false, arm: () => undefined, clear: () => undefined };

function makeLifetime(runner: EffectRunner, scope: Scope.Closeable): Lifetime {
  const isClosed = (): boolean => scope.state._tag === 'Closed';
  const provide = <A>(effect: Effect.Effect<A, never, Scope.Scope>): A => runner.runSync(Scope.provide(effect, scope));

  const lifetime: Lifetime = {
    get closed() { return isClosed(); },
    defer: (release) => {
      if (isClosed()) {
        runAction(release);
        return;
      }
      provide(Scope.addFinalizer(scope, Effect.sync(() => { runAction(release); })));
    },
    acquire: (create, release) => {
      if (isClosed()) {
        const resource = create();
        runAction(() => { release(resource); });
        return resource;
      }
      return provide(Effect.acquireRelease(
        Effect.sync(create),
        (resource) => Effect.sync(() => { runAction(() => { release(resource); }); }),
      ));
    },
    listen: (target, type, handler, options) => {
      if (isClosed()) return;
      provide(listen(target, type, handler, options));
    },
    slot: () => {
      if (isClosed()) return closedSlot;
      const handle = provide(FiberHandle.make<void>());
      let waiting: Fiber.Fiber<void> | undefined;
      return {
        get armed() { return waiting !== undefined && !isClosed(); },
        arm: (delay, action) => {
          if (isClosed()) return;
          const fiber = runner.runSync(FiberHandle.run(handle, timerSleep(delay)));
          waiting = fiber;
          // The handle forgets an ended fiber before this observer runs, so the
          // action may re-arm, clear or close without waiting on itself. A wait
          // that was replaced, cleared or closed just as it woke runs nothing.
          fiber.addObserver((exit) => {
            if (waiting !== fiber) return;
            waiting = undefined;
            if (Exit.isSuccess(exit) && !isClosed()) runAction(action);
          });
        },
        // Interrupting the fiber needs no runtime, so a slot can still be
        // cleared after a test disposed the runner it was armed on.
        clear: () => {
          const fiber = waiting;
          waiting = undefined;
          fiber?.interruptUnsafe();
        },
      };
    },
    await<A, E>(effect: Effect.Effect<A, E>, settle: (outcome: Settled<A>) => void) {
      if (isClosed()) return;
      const handle = provide(FiberHandle.make<A, E>());
      const fiber = runner.runSync(FiberHandle.run(handle, effect));
      fiber.addObserver((exit) => {
        if (Exit.isSuccess(exit)) {
          runAction(() => { settle({ kind: 'succeeded', value: exit.value }); });
          return;
        }
        const report = causeReport(exit.cause);
        // Interruption means the lifetime moved on; there is nothing to settle.
        if (report.primary === undefined) return;
        recordReport(report);
        const { error } = report.primary;
        runAction(() => { settle({ kind: 'failed', error }); });
      });
    },
    child: () => {
      if (isClosed()) {
        const closed = Scope.makeUnsafe();
        runner.runSync(Scope.close(closed, Exit.void));
        return makeLifetime(runner, closed);
      }
      return makeLifetime(runner, runner.runSync(Scope.fork(scope)));
    },
    close: () => {
      if (isClosed()) return;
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
