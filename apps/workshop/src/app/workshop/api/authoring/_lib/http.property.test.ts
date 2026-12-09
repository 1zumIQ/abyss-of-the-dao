import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { projectWorkshopAuthoringHttpError } from './http';

const TRAPS = ['get', 'getPrototypeOf', 'getOwnPropertyDescriptor', 'has', 'ownKeys'] as const;

type Thrown =
  | Readonly<{ kind: 'value'; value: unknown }>
  | Readonly<{ kind: 'hostile'; traps: readonly (typeof TRAPS)[number][]; overError: boolean; wrapped: boolean }>
  | Readonly<{ kind: 'accessor'; key: 'check' | 'cause' }>;

/**
 * Thrown values are described, then built inside the property, because fast-check
 * itself reflects on generated values. Hostile ones have failing reflection traps
 * or throwing accessors: what a broken or hostile library may throw.
 */
const thrownArb: fc.Arbitrary<Thrown> = fc.oneof(
  fc.anything().map((value) => ({ kind: 'value' as const, value })),
  fc.record({
    kind: fc.constant('hostile' as const),
    traps: fc.subarray([...TRAPS], { minLength: 1 }),
    overError: fc.boolean(),
    wrapped: fc.boolean(),
  }),
  fc.record({ kind: fc.constant('accessor' as const), key: fc.constantFrom('check' as const, 'cause' as const) }),
);

function build(thrown: Thrown): unknown {
  switch (thrown.kind) {
    case 'value':
      return thrown.value;
    case 'accessor':
      return Object.defineProperty(new Error('accessor'), thrown.key, {
        get() {
          throw new Error(`hostile ${thrown.key}`);
        },
      });
    case 'hostile': {
      const proxy = new Proxy(thrown.overError ? new Error('hostile') : {}, Object.fromEntries(thrown.traps.map((trap) => [trap, () => {
        throw new Error(`hostile ${trap}`);
      }])));
      return thrown.wrapped ? new Error('wrapped', { cause: proxy }) : proxy;
    }
  }
}

const labelArb = fc.stringMatching(/^[A-Za-z0-9_]{1,12}$/u);
const checkArb = fc.record({
  reason: labelArb,
  expected: fc.dictionary(labelArb, fc.oneof(fc.nat(), fc.anything()), { maxKeys: 12 }),
  observed: fc.dictionary(labelArb, fc.oneof(fc.nat(), fc.anything()), { maxKeys: 12 }),
});

/** A cause chain of plain errors with one check at `depth`, the rest decoys. */
const checkedChainArb = fc.tuple(checkArb, fc.nat(REPORTED_FAILURE_LIMITS.causes + 2)).map(([check, depth]) => {
  let current: unknown = Object.assign(new Error(`depth ${depth}`), { check });
  for (let level = depth - 1; level >= 0; level -= 1) {
    current = new Error(`depth ${level}`, { cause: current });
  }
  return { error: current, check, depth };
});

describe('authoring HTTP failure projection', () => {
  it('maps any thrown value, hostile proxies and throwing accessors included, to a failure outcome without throwing', () => {
    fc.assert(
      fc.property(
        thrownArb,
        (thrown) => {
          const outcome = projectWorkshopAuthoringHttpError(build(thrown));
          expect(outcome.response).toBeInstanceOf(Response);
          expect(outcome.status).toBe(outcome.response.status);
        },
      ),
      { numRuns: 300, seed: 20261228 },
    );
  });

  it('projects the first check within the reported cause depth, with at most 16 integer counters', () => {
    fc.assert(
      fc.property(checkedChainArb, ({ error, check, depth }) => {
        const { errorProjection } = projectWorkshopAuthoringHttpError(error);

        if (depth > REPORTED_FAILURE_LIMITS.causes) {
          expect(errorProjection).toBeUndefined();
          return;
        }
        expect(errorProjection).toMatchObject({ kind: 'WorkshopAuthoringCheck', reason: check.reason });
        const counters = (errorProjection as { counters?: Record<string, unknown> }).counters ?? {};
        expect(Object.keys(counters).length).toBeLessThanOrEqual(16);
        for (const [name, value] of Object.entries(counters)) {
          const [side, ...rest] = name.split('_');
          expect(['expected', 'observed']).toContain(side);
          expect(check[side as 'expected' | 'observed'][rest.join('_')]).toBe(value);
          expect(Number.isSafeInteger(value) && (value as number) >= 0).toBe(true);
        }
      }),
      { numRuns: 200, seed: 20261229 },
    );
  });
});
