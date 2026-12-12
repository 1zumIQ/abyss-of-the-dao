import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';

import { reportWorkshopHttpFailure, WorkshopHttpRejection } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter, mapAndReportWorkshopHttpFailure } from './reporter';

const request = new Request('https://example.com/workshop/api/assets/uploads', { method: 'POST' });

// A thrown value can be anything, including a Proxy whose prototype lookup throws.
// It is built inside the predicate: a hostile value would also break fast-check's own counterexample printer.
const hostileKinds = {
  'proxy-object': () => new Proxy({}, { getPrototypeOf() { throw new Error('prototype trap'); } }),
  'proxy-error': () => new Proxy(new Error('wrapped'), { getPrototypeOf() { throw new Error('prototype trap'); } }),
  'null-prototype': () => Object.create(null) as object,
} as const;
const thrownArb = fc.oneof(
  fc.anything().map((value) => ({ kind: 'plain' as const, value })),
  fc.constantFrom(...(Object.keys(hostileKinds) as (keyof typeof hostileKinds)[])).map((kind) => ({ kind })),
);
const materialize = (input: { kind: 'plain'; value: unknown } | { kind: keyof typeof hostileKinds }): unknown =>
  input.kind === 'plain' ? input.value : hostileKinds[input.kind]();

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop HTTP failure mapping', () => {
  it('answers with the mapped response for any thrown value, never throwing itself', () => {
    installWorkshopFailureReporter(() => undefined);
    fc.assert(
      fc.property(thrownArb, fc.integer({ min: 400, max: 599 }), (input, status) => {
        const error = materialize(input);
        const response = mapAndReportWorkshopHttpFailure(
          error, 'assets', 'upload', () => new Response(null, { status }), request,
        );
        expect(response.status).toBe(status);

        const injected = reportWorkshopHttpFailure(
          () => undefined, error, 'assets', 'upload', { response: new Response(null, { status }), status }, request,
        );
        expect(injected.status).toBe(status);
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('returns a completed rejection unchanged whatever the mapper would answer', () => {
    fc.assert(
      fc.property(fc.integer({ min: 400, max: 599 }), (status) => {
        const rejected = new Response(null, { status });
        const response = mapAndReportWorkshopHttpFailure(
          new WorkshopHttpRejection(rejected), 'assets', 'upload', () => new Response(null, { status: 500 }), request,
        );
        expect(response).toBe(rejected);
      }),
      { numRuns: 50, seed: 20261209 },
    );
  });
});
