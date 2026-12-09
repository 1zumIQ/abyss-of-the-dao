import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { logWikiServerFailure, reportWikiRequestFailure } from './failure';

afterEach(() => vi.restoreAllMocks());

function silenceConsole() {
  return {
    errors: vi.spyOn(console, 'error').mockImplementation(() => undefined),
    warnings: vi.spyOn(console, 'warn').mockImplementation(() => undefined),
  };
}

/** Record values JSON cannot serialize, beside ordinary ones. */
const awkwardValueArb = fc.oneof(
  fc.jsonValue(),
  fc.bigInt(),
  fc.constant(undefined),
  fc.constant('cycle'),
);

describe('logWikiServerFailure', () => {
  it('never throws and always returns the record\'s failure ID, for any record', () => {
    fc.assert(
      fc.property(
        fc.dictionary(fc.string({ maxLength: 8 }), awkwardValueArb, { maxKeys: 5 }),
        fc.option(fc.uuid(), { nil: undefined }),
        fc.option(fc.anything(), { nil: undefined }),
        (fields, failureId, error) => {
          silenceConsole();
          const record: Record<string, unknown> = { ...fields, event: 'wiki_test_failure' };
          for (const [key, value] of Object.entries(record)) if (value === 'cycle') record[key] = record;
          if (failureId !== undefined) record.failureId = failureId;

          const returned = logWikiServerFailure(record as { event: string }, error);
          expect(typeof returned).toBe('string');
          expect(returned.length).toBeGreaterThan(0);
          if (failureId !== undefined) expect(returned).toBe(failureId);
          vi.restoreAllMocks();
        },
      ),
      { numRuns: 200, seed: 20261224 },
    );
  });
});

describe('reportWikiRequestFailure', () => {
  it('records no part of a request\'s query or fragment, for any requested path', () => {
    const secretArb = fc.stringMatching(/^[A-Za-z0-9]{12,24}$/u).map((token) => `S3cret${token}`);
    fc.assert(
      fc.property(
        fc.oneof(fc.webPath(), fc.string({ maxLength: 40 }), fc.constantFrom('', '//evil.example/x', '/a/../b', 'http://other.example/p')),
        fc.constantFrom('?', '?code=', '?a=1&token=', '#', '#access_token=', '?x=1#frag='),
        secretArb,
        (path, separator, secret) => {
          const output = silenceConsole();
          const failureId = reportWikiRequestFailure(new Error('render failed'), {
            method: 'GET',
            path: `${path}${separator}${secret}`,
            routerKind: 'App Router',
            routePath: '/[locale]',
            routeType: 'render',
            rsc: false,
            prefetch: false,
          });

          expect(failureId).toEqual(expect.any(String));
          const lines = [...output.errors.mock.calls, ...output.warnings.mock.calls].map(([line]) => String(line));
          expect(lines).toHaveLength(1);
          expect(lines[0]).not.toContain(secret);
          vi.restoreAllMocks();
        },
      ),
      { numRuns: 200, seed: 20261225 },
    );
  });
});
