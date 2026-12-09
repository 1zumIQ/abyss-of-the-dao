import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { parseSentryDsn } from '@daoyuan/monitoring/sentry';

type Part = Readonly<{ text: string; valid: boolean }>;

const part = (text: string, valid: boolean): Part => ({ text, valid });

// Each DSN component, canonical or not, with whether a canonical public DSN may contain it.
const schemeArb = fc.constantFrom(part('https://', true), part('http://', false), part('HTTPS://', false));
const keyArb = fc.oneof(
  fc.stringMatching(/^[A-Za-z0-9_]{1,16}$/u).map((key) => part(`${key}@`, true)),
  fc.constantFrom(part('', false), part('public-key@', false), part('key:secret@', false), part('%61@', false)),
);
const hostArb = fc.oneof(
  fc.constantFrom('sentry.example', 'o1.ingest.sentry.io', '127.0.0.1').map((host) => part(host, true)),
  fc.constantFrom(part('Sentry.Example', false), part('sentry.example:443', false)),
  fc.integer({ min: 1, max: 65_535 }).filter((port) => port !== 443).map((port) => part(`sentry.example:${port}`, true)),
);
const pathArb = fc.oneof(
  fc.constantFrom(part('/', true), part('/api/', true), part('/a/b/', true)),
  fc.constantFrom(part('/./', false), part('/../', false), part('/A%2F/', true)),
);
const projectArb = fc.oneof(
  fc.integer({ min: 0, max: 10_000_000 }).map((id) => part(String(id), true)),
  fc.constantFrom(part('project', false), part('', false), part('4x', false)),
);
const suffixArb = fc.constantFrom(
  part('', true),
  part('/', true),
  part('?', false),
  part('#', false),
  part('?a=1', false),
  part('#frag', false),
);

describe('Sentry DSN destination policy', () => {
  it('accepts exactly the DSNs whose every component is canonical and public', () => {
    fc.assert(
      fc.property(schemeArb, keyArb, hostArb, pathArb, projectArb, suffixArb, (...parts) => {
        const dsn = parts.map(({ text }) => text).join('');
        expect(parseSentryDsn(dsn)).toBe(parts.every(({ valid }) => valid) ? dsn : null);
      }),
      { numRuns: 300, seed: 20261214 },
    );
  });

  it('returns its input or null for any value and is idempotent', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.string({ maxLength: 64 }), fc.webUrl({ withQueryParameters: true, withFragments: true }), fc.anything()),
        (value) => {
          const parsed = parseSentryDsn(value);
          expect(parsed === null || parsed === value).toBe(true);
          if (parsed !== null) {
            expect(new URL(parsed).href).toBe(parsed);
            expect(parseSentryDsn(parsed)).toBe(parsed);
          }
        },
      ),
      { numRuns: 300, seed: 20261215 },
    );
  });
});
