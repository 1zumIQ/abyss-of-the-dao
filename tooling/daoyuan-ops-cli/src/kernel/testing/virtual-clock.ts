import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import * as Scheduler from 'effect/Scheduler';
import * as TestClock from 'effect/testing/TestClock';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

export type VirtualClock = Readonly<{
  /** Pass this to the code under test in place of `liveRunner`. */
  runner: EffectRunner;
  /**
   * Resolves with the duration of the next sleep the code starts (a deadline,
   * a poll interval, a timeout), in milliseconds, once that sleep is pending.
   */
  nextSleep: () => Promise<number>;
  /** Moves the virtual clock; sleeps that come due run before it resolves. */
  advance: (duration: Duration.Input) => Promise<void>;
  /** Moves the clock past every sleep the code starts until `pending` settles. */
  settle: <A>(pending: Promise<A>) => Promise<A>;
  dispose: () => Promise<void>;
}>;

/**
 * A runner on Effect's TestClock that also announces each sleep. Code that
 * mixes real I/O (a child process, a fetch fake) with timers reaches a sleep
 * after an unknown number of event-loop turns; a test waits for the
 * announcement instead of guessing when to advance. The clock starts at the
 * real time, so timestamps the code compares against wall-clock data stay
 * meaningful.
 */
export function makeVirtualClock(startMillis = Date.now()): VirtualClock {
  const announced: number[] = [];
  const waiting: Array<(milliseconds: number) => void> = [];
  const announce = (milliseconds: number) => {
    const waiter = waiting.shift();
    if (waiter) waiter(milliseconds);
    else announced.push(milliseconds);
  };
  let testClock: TestClock.TestClock | undefined;
  const announcing = Layer.effectContext(Effect.gen(function* () {
    const clock = (yield* Clock.Clock) as TestClock.TestClock;
    const scheduler = yield* Scheduler.Scheduler;
    yield* clock.setTime(startMillis);
    testClock = clock;
    const announcingClock: Clock.Clock = {
      ...clock,
      sleep: (duration) => Effect.sync(() => { announce(Duration.toMillis(duration)); }).pipe(
        Effect.andThen(clock.sleep(duration)),
      ),
    };
    return Context.make(Clock.Clock, announcingClock).pipe(Context.add(Scheduler.Scheduler, scheduler));
  })).pipe(Layer.provide(TestClock.layer()));
  const runtime = ManagedRuntime.make(announcing);
  const runner: EffectRunner = {
    runFork: (effect, options) => runtime.runFork(effect, options),
    runPromiseExit: (effect, options) => runtime.runPromiseExit(effect, options),
    runSync: (effect) => runtime.runSync(effect),
  };
  const nextSleep = () => {
    const ready = announced.shift();
    return ready === undefined
      ? new Promise<number>((resolvePromise) => { waiting.push(resolvePromise); })
      : Promise.resolve(ready);
  };
  const advance = (duration: Duration.Input) => runtime.runPromise(Effect.suspend(() => {
    if (testClock === undefined) return Effect.die(new Error('The virtual clock has not started'));
    return testClock.adjust(duration);
  }));
  return {
    runner,
    nextSleep,
    advance,
    async settle(pending) {
      // Only settlement matters here; `pending` itself is returned with its outcome.
      const done = Promise.allSettled([pending]).then(() => null);
      for (;;) {
        const ready = announced.shift();
        let take: ((milliseconds: number) => void) | undefined;
        const sleep = ready === undefined
          ? new Promise<number>((resolvePromise) => {
            take = resolvePromise;
            waiting.push(resolvePromise);
          })
          : Promise.resolve(ready);
        const next = await Promise.race([done, sleep]);
        if (next === null) {
          // The code finished first; later sleeps belong to later waiters.
          if (ready !== undefined) announced.unshift(ready);
          const index = take === undefined ? -1 : waiting.indexOf(take);
          if (index !== -1) waiting.splice(index, 1);
          return pending;
        }
        await advance(Duration.millis(next));
      }
    },
    dispose: () => runtime.dispose(),
  };
}
