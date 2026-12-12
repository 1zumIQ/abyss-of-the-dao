import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { anyAbortSignal } from './abort-signal';

const nativeAny = Object.getOwnPropertyDescriptor(AbortSignal, 'any')!;

afterEach(() => {
  Object.defineProperty(AbortSignal, 'any', nativeAny);
});

describe('composed abort signal without AbortSignal.any', () => {
  it('aborts when, and with the reason with which, the engine composition does', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 4 }).chain((count) => fc.record({
          count: fc.constant(count),
          // Sources aborted before composing, then abort steps afterwards.
          before: fc.subarray(Array.from({ length: count }, (_, index) => index)),
          after: fc.array(fc.nat({ max: Math.max(count - 1, 0) }), { maxLength: 6 }),
        })),
        ({ count, before, after }) => {
          const controllers = Array.from({ length: count }, () => new AbortController());
          let reason = 0;
          for (const index of before) controllers[index]!.abort(`reason-${reason++}`);
          const signals = controllers.map(({ signal }) => signal);

          const engine = AbortSignal.any(signals);
          Reflect.deleteProperty(AbortSignal, 'any');
          const fallback = anyAbortSignal(signals);
          Object.defineProperty(AbortSignal, 'any', nativeAny);

          const observed = () => ({ aborted: fallback.aborted, reason: fallback.reason as unknown });
          expect(observed()).toEqual({ aborted: engine.aborted, reason: engine.reason as unknown });
          for (const index of count === 0 ? [] : after) {
            controllers[index]!.abort(`reason-${reason++}`);
            expect(observed()).toEqual({ aborted: engine.aborted, reason: engine.reason as unknown });
          }
        },
      ),
      { numRuns: 200, seed: 20261214 },
    );
  });
});
