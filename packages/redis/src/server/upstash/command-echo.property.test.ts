import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { redactCommandEcho } from './command-echo';

const secretTokenArb = fc
  .stringMatching(/^[A-Za-z0-9_-]{16,40}$/u)
  .map((body) => `SECRET_TOK_${body}`);

const markerArb = fc.constantFrom(', command was: ', ', with args beginning with:');

function collectReachableStrings(value: unknown, maxDepth = 12): string[] {
  const seen = new Set<object>();
  const strings: string[] = [];
  let current: unknown = value;
  let depth = 0;
  while (typeof current === 'object' && current !== null && depth < maxDepth && !seen.has(current)) {
    seen.add(current);
    const record = current as { message?: unknown; stack?: unknown; cause?: unknown };
    if (typeof record.message === 'string') strings.push(record.message);
    if (typeof record.stack === 'string') strings.push(record.stack);
    current = record.cause;
    depth += 1;
  }
  return strings;
}

describe('Redis command and response echo redaction', () => {
  it('removes injected secret tokens from message, stack header, and nested/cyclic cause chains', () => {
    fc.assert(
      fc.property(
        secretTokenArb,
        markerArb,
        fc.integer({ min: 1, max: 5 }),
        fc.boolean(),
        fc.boolean(),
        (secret, marker, depth, makeCyclic, freezeRoot) => {
          const errors: Error[] = [];
          for (let i = 0; i < depth; i += 1) {
            const err = new Error(`ERR failed step ${i}${marker}SET k ${secret}`);
            if (i > 0) errors[i - 1]!.cause = err;
            errors.push(err);
          }
          if (makeCyclic) {
            errors[errors.length - 1]!.cause = errors[0];
          }
          if (freezeRoot) {
            Object.freeze(errors[0]!);
          }

          const redacted = redactCommandEcho(errors[0], 'auth.session.write');
          for (const text of collectReachableStrings(redacted)) {
            expect(text).not.toContain(secret);
          }
        },
      ),
      { numRuns: 150, seed: 20261217 },
    );
  });

  it('redacts UpstashJSONParseError and its immediate SyntaxError cause without leaking body fragments', () => {
    fc.assert(
      fc.property(secretTokenArb, (secret) => {
        const syntaxCause = new SyntaxError(`Unexpected token ${secret} in JSON`);
        const parseError = new Error(`Unable to parse response body: ${secret}`, {
          cause: syntaxCause,
        });
        parseError.name = 'UpstashJSONParseError';

        const redacted = redactCommandEcho(parseError, 'applause.read');
        for (const text of collectReachableStrings(redacted)) {
          expect(text).not.toContain(secret);
        }
      }),
      { numRuns: 100, seed: 20261218 },
    );
  });
});
