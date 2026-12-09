import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Duration from 'effect/Duration';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';

import type { EffectRunner } from '@daoyuan/effect-kit/run';

/** The injected timers an older caller still passes. */
export type LegacyTimers = Readonly<{
  now(): number;
  setTimeout(callback: () => void, delayMs: number): unknown;
  clearTimeout(timer: unknown): void;
}>;

/**
 * A runner whose Clock is the caller's own timers, so a caller that still
 * passes the deprecated timer options keeps exactly the timing it chose,
 * including timers that never fire. New callers pass a runner instead.
 */
export function runnerFromLegacyTimers(timers: LegacyTimers): EffectRunner {
  const nanos = () => BigInt(Math.round(timers.now() * 1_000_000));
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => timers.now(),
    currentTimeMillis: Effect.sync(() => timers.now()),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: nanos,
    monotonicTimeNanos: Effect.sync(nanos),
    sleep: (duration) => Effect.callback<void>((resume) => {
      const timer = timers.setTimeout(() => { resume(Effect.void); }, Duration.toMillis(duration));
      return Effect.sync(() => { timers.clearTimeout(timer); });
    }),
  };
  const runtime = ManagedRuntime.make(Layer.succeedContext(Context.make(Clock.Clock, clock)));
  return {
    runFork: (effect, options) => runtime.runFork(effect, options),
    runPromiseExit: (effect, options) => runtime.runPromiseExit(effect, options),
    runSync: (effect) => runtime.runSync(effect),
  };
}
