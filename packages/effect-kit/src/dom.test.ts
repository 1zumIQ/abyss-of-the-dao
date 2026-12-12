import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';

import { listen, nextEvent } from '@daoyuan/effect-kit/dom';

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
