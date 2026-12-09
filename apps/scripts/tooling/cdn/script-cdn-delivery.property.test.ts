// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { LATEST_CACHE_CONTROL, SCRIPT_CHANNELS } from '../release/script-release-manifest';
import { createCloudflarePurgePrefix, verifyPublishedLatestPackage } from './script-cdn-delivery';

// Origins as an operator may type them: custom hosts, ports, upper case and trailing slashes.
const originArb = fc.record({
  scheme: fc.constantFrom('https', 'http'),
  host: fc.domain(),
  upper: fc.boolean(),
  port: fc.option(fc.integer({ min: 1, max: 65_535 }), { nil: undefined }),
  slashes: fc.nat({ max: 3 }),
}).map(({ scheme, host, upper, port, slashes }) => (
  `${scheme}://${upper ? host.toUpperCase() : host}${port === undefined ? '' : `:${port}`}${'/'.repeat(slashes)}`
));
const segmentArb = fc.stringMatching(/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,11}$/u).filter((value) => value !== '..' && value !== '.');
const relativePathArb = fc.array(segmentArb, { minLength: 1, maxLength: 3 }).map((segments) => segments.join('/'));

/** Answers every asset as published, recording the URLs read. */
function publishedCdn(files: readonly Readonly<{ relativePath: string; bytes: Buffer }>[], requested: string[]) {
  return async (url: string) => {
    requested.push(url);
    const file = files.find(({ relativePath }) => url.endsWith(`/${relativePath}`));
    return new Response(new Uint8Array(file?.bytes ?? Buffer.alloc(0)), {
      headers: { 'cache-control': LATEST_CACHE_CONTROL, 'content-type': 'text/javascript; charset=utf-8' },
    });
  };
}

describe('Scripts CDN latest delivery', () => {
  it('purges a host/path prefix that covers every latest asset the release verification reads', async () => {
    await fc.assert(
      fc.asyncProperty(
        originArb,
        fc.constantFrom(...SCRIPT_CHANNELS),
        fc.uniqueArray(relativePathArb, { minLength: 1, maxLength: 4 }),
        async (assetOrigin, channel, paths) => {
          const prefix = createCloudflarePurgePrefix(assetOrigin, channel);
          expect(prefix).not.toMatch(/^[a-z]+:/iu);
          expect(prefix.endsWith(`/scripts/${channel}/latest/`)).toBe(true);

          const files = paths.map((relativePath) => ({
            relativePath, bytes: Buffer.from(relativePath), contentType: 'text/javascript',
          }));
          const requested: string[] = [];
          await verifyPublishedLatestPackage({
            assetOrigin, channel, files, fetchAsset: publishedCdn(files, requested), retryDelaysMs: [0],
          });
          expect(requested).toHaveLength(files.length);
          for (const url of requested) {
            const parsed = new URL(url);
            expect(`${parsed.host}${parsed.pathname}`.startsWith(prefix)).toBe(true);
          }
        },
      ),
      { numRuns: 100, seed: 20261243 },
    );
  });

  it('refuses to verify an asset path that escapes its channel package', async () => {
    await fc.assert(
      fc.asyncProperty(
        originArb,
        fc.constantFrom(...SCRIPT_CHANNELS),
        fc.integer({ min: 1, max: 4 }),
        segmentArb,
        async (assetOrigin, channel, ups, name) => {
          const files = [{ relativePath: `${'../'.repeat(ups)}${name}`, bytes: Buffer.from('x'), contentType: 'text/javascript' }];
          const requested: string[] = [];
          await expect(verifyPublishedLatestPackage({
            assetOrigin, channel, files, fetchAsset: publishedCdn(files, requested), retryDelaysMs: [0],
          })).rejects.toThrow();
          expect(requested).toEqual([]);
        },
      ),
      { numRuns: 100, seed: 20261244 },
    );
  });
});
