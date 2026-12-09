import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reportWorkshopClientFailure } from './browser-reporter';

// A caught value can be anything, including a Proxy whose prototype lookup throws.
// It is built inside the predicate: a hostile value would also break fast-check's own counterexample printer.
const hostileKinds = {
  'proxy-object': () => new Proxy({}, { getPrototypeOf() { throw new Error('prototype trap'); } }),
  'proxy-error': () => new Proxy(new Error('wrapped'), { getPrototypeOf() { throw new Error('prototype trap'); } }),
  'null-prototype': () => Object.create(null) as object,
} as const;
const caughtArb = fc.oneof(
  fc.anything().map((value) => ({ kind: 'plain' as const, value })),
  fc.constantFrom(...(Object.keys(hostileKinds) as (keyof typeof hostileKinds)[])).map((kind) => ({ kind })),
);
const materialize = (input: { kind: 'plain'; value: unknown } | { kind: keyof typeof hostileKinds }): unknown =>
  input.kind === 'plain' ? input.value : hostileKinds[input.kind]();

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('Workshop browser failure reporting', () => {
  it('reports any caught value without throwing into the caller', () => {
    fc.assert(
      fc.property(caughtArb, fc.boolean(), (input, logToConsole) => {
        const error = materialize(input);
        const failureId = reportWorkshopClientFailure(
          error, { subsystem: 'assets', operation: 'upload' }, { logToConsole },
        );
        expect(failureId === null || typeof failureId === 'string').toBe(true);
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });
});
