import fc from 'fast-check';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIpBadgeResponse } from './response';

afterEach(() => vi.restoreAllMocks());

/** Header text a client or proxy could send: printable ASCII and tabs. */
const headerTextArb = fc.stringMatching(/^[\t\x20-\x7e]{0,60}$/u);
const ipArb = fc.oneof(
  fc.tuple(...Array.from({ length: 4 }, () => fc.integer({ min: 0, max: 255 }))).map((octets) => octets.join('.')),
  fc.constantFrom('2001:db8::7', '::ffff:203.0.113.7', 'fe80::1%eth0'),
);
/** Headers whose rejected values must not be copied; the Ray ID is recorded on purpose. */
const HEADERS = [
  'accept-language', 'cf-connecting-ip', 'cf-connecting-ipv6', 'cf-ipcountry', 'x-real-ip', 'x-vercel-ip-country',
] as const;

describe('createIpBadgeResponse', () => {
  it('answers every request with an SVG badge, and neither it nor the failure record carries markup or rejected header text', async () => {
    const secretArb = fc.stringMatching(/^[A-Za-z0-9]{8,16}$/u).map((token) => `S3cret${token}`);
    await fc.assert(
      fc.asyncProperty(
        secretArb.chain((secret) => fc.tuple(
          fc.constant(secret),
          fc.record(
            Object.fromEntries(HEADERS.map((name) => [name, fc.oneof(
              headerTextArb.map((text) => `${text}<svg onload=1>${secret}`),
              headerTextArb,
              ipArb,
            )])) as Record<(typeof HEADERS)[number], fc.Arbitrary<string>>,
            { requiredKeys: [] },
          ),
          fc.option(fc.constant('0123456789abcdef-NRT'), { nil: undefined }),
        )),
        async ([secret, sources, rayId]) => {
          const headers = { ...sources, ...(rayId === undefined ? {} : { 'cf-ray': rayId }) };
          vi.restoreAllMocks();
          const output = [
            vi.spyOn(console, 'error').mockImplementation(() => undefined),
            vi.spyOn(console, 'warn').mockImplementation(() => undefined),
          ];
          const response = createIpBadgeResponse(new Request('https://check-ip.mayuworld.com/', { headers }));
          const svg = await response.text();

          expect(response.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
          expect(svg.startsWith('<svg')).toBe(true);
          expect(svg).not.toContain(secret);
          expect(svg).not.toMatch(/<(?:image|script)\b|onload=/iu);
          const records = output.flatMap((spy) => spy.mock.calls.map(([line]) => String(line)));
          for (const record of records) expect(record).not.toContain(secret);
        },
      ),
      { numRuns: 200, seed: 20261232 },
    );
  });
});
