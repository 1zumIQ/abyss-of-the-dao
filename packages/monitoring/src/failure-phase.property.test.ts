import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { serializeFailure } from '@daoyuan/monitoring/failure-phase';

const secretArb = fc.stringMatching(/^[A-Za-z0-9_-]{10,24}$/u).map((value) => `SEC_${value}`);
const queryArb = fc.constantFrom(
  'select "id" from "users" where "email" = $1',
  'insert into "sessions" ("token", "user_id") values ($1, $2)',
  'update "drafts" set "body" = $1 where "id" = $2 returning *',
);

type Secret = Readonly<{ kind: 'drizzle' | 'url' | 'credential'; query: string; values: readonly string[] }>;

const secretPlacementArb: fc.Arbitrary<Secret> = fc.record({
  kind: fc.constantFrom('drizzle' as const, 'url' as const, 'credential' as const),
  query: queryArb,
  values: fc.array(secretArb, { minLength: 1, maxLength: 3 }),
});

/** An error that carries secrets the way the runtime produces them. */
function secretError({ kind, query, values }: Secret): Error {
  if (kind === 'drizzle') {
    // Drizzle appends bound values to the statement and keeps them as `params`.
    return Object.assign(new Error(`Failed query: ${query}\nparams: ${values.join(',')}`), { query, params: [...values] });
  }
  if (kind === 'url') {
    return new Error(`fetch failed: https://r2.daoyuan.test/object?X-Amz-Signature=${values.join('&t=')}`);
  }
  return Object.assign(new Error('provider refused the request'), { token: values[0], apiKey: values.at(-1) });
}

type Wrap = 'cause' | 'aggregate' | 'property' | 'array-property';

/** Nests `inner` the ways reported failures nest: causes, aggregates and error properties. */
function wrap(inner: unknown, how: Wrap, depth: number): Error {
  const message = `layer ${depth}`;
  if (how === 'cause') return new Error(message, { cause: inner });
  if (how === 'aggregate') return new AggregateError([new Error('sibling'), inner], message);
  if (how === 'property') return Object.assign(new Error(message), { detail: { inner } });
  return Object.assign(new Error(message), { attempts: [inner] });
}

describe('serialized failure redaction', () => {
  it('never carries a bound query value, URL query or credential property at any nesting', () => {
    fc.assert(
      fc.property(
        secretPlacementArb,
        fc.array(fc.constantFrom<Wrap>('cause', 'aggregate', 'property', 'array-property'), { maxLength: 4 }),
        (placement, wrappers) => {
          const root = wrappers.reduce<unknown>((inner, how, depth) => wrap(inner, how, depth), secretError(placement));
          const serialized = JSON.stringify(serializeFailure(root));
          for (const value of placement.values) expect(serialized).not.toContain(value);
          if (placement.kind === 'drizzle' && wrappers.length === 0) {
            expect(serializeFailure(root)).toMatchObject({
              message: `Failed query: ${placement.query}`,
              properties: { query: placement.query, params: '[Redacted]' },
            });
          }
        },
      ),
      { numRuns: 300, seed: 20261217 },
    );
  });
});
