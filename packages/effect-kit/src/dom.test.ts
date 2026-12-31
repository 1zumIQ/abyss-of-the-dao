import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { listen, nextEvent, untilAborted } from '@daoyuan/effect-kit/dom';

describe('listen', () => {
  it.effect('delivers events until its scope closes', () =>
    Effect.gen(function* () {
      const target = new EventTarget();
      const seen: string[] = [];

      yield* Effect.scoped(Effect.gen(function* () {
        yield* listen(target, 'message', (event) => { seen.push(event.type); });
        target.dispatchEvent(new Event('message'));
      }));
      target.dispatchEvent(new Event('message'));

      expect(seen).toEqual(['message']);
    }));
});

describe('nextEvent', () => {
  it.effect('completes with the first accepted event', () =>
    Effect.gen(function* () {
      const target = new EventTarget();
      const fiber = yield* Effect.forkChild(nextEvent<CustomEvent<number>>(target, 'tick', (event) => event.detail > 1));
      yield* Effect.yieldNow;

      target.dispatchEvent(new CustomEvent('tick', { detail: 1 }));
      target.dispatchEvent(new CustomEvent('tick', { detail: 2 }));

      expect((yield* Fiber.join(fiber)).detail).toBe(2);
    }));
});

describe('untilAborted', () => {
  it.effect('interrupts the work and fails with the abort reason', () =>
    Effect.gen(function* () {
      const controller = new AbortController();
      const reason = new Error('caller left');
      let interrupted = false;
      const fiber = yield* Effect.forkChild(Effect.flip(untilAborted(
        Effect.never.pipe(Effect.onInterrupt(() => Effect.sync(() => { interrupted = true; }))),
        controller.signal,
      )));
      yield* Effect.yieldNow;

      controller.abort(reason);

      expect(yield* Fiber.join(fiber)).toBe(reason);
      expect(interrupted).toBe(true);
    }));

  it.effect('starts nothing under an already aborted signal and fails with the mapped reason', () =>
    Effect.gen(function* () {
      let started = false;
      const failure = yield* Effect.flip(untilAborted(
        Effect.sync(() => { started = true; }),
        AbortSignal.abort('left'),
        (signal) => ({ kind: 'cancelled', reason: signal.reason as unknown }),
      ));

      expect(failure).toEqual({ kind: 'cancelled', reason: 'left' });
      expect(started).toBe(false);
    }));

  it.effect('sees an abort the work itself raises before it waits', () =>
    Effect.gen(function* () {
      const controller = new AbortController();
      const failure = yield* Effect.flip(untilAborted(
        Effect.sync(() => { controller.abort('own abort'); }).pipe(Effect.andThen(Effect.never)),
        controller.signal,
      ));

      expect(failure).toBe('own abort');
    }));

  it.effect('answers as the work does without a signal, or when it settles first', () =>
    Effect.gen(function* () {
      const { signal } = new AbortController();
      const listeners = new Set<unknown>();
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      signal.addEventListener = (...args: Parameters<typeof add>) => { listeners.add(args[1]); add(...args); };
      signal.removeEventListener = (...args: Parameters<typeof remove>) => { listeners.delete(args[1]); remove(...args); };

      expect(yield* untilAborted(Effect.succeed('done'), undefined)).toBe('done');
      expect(yield* untilAborted(Effect.yieldNow.pipe(Effect.as('done')), signal)).toBe('done');
      expect(yield* Effect.flip(untilAborted(Effect.fail('refused'), signal))).toBe('refused');
      expect(listeners.size).toBe(0);
    }));
});
