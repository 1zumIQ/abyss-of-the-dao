import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { evaluateBrowserWriteOrigin } from '@daoyuan/http/browser-write';
import {
  normalizeOrigin,
  parseBrowserOriginHeader,
  parseOriginList,
} from '@daoyuan/http/origins';
import { hasIdentityContentEncoding, readBoundedRequestBody } from '@daoyuan/http/request-body';

const schemeArb = fc.constantFrom('http', 'https');
const hostArb = fc.constantFrom('example.com', 'daoyuan.mayuworld.com', '127.0.0.1', 'localhost');
const portArb = fc.constantFrom('', ':80', ':443', ':3000', ':8443');
const pathArb = fc.constantFrom('', '/', '/workshop', '/api?x=1', '/p#frag');

describe('HTTP origin normalization, browser-write attestation & bounded body reads', () => {
  it('proves normalizeOrigin is idempotent and parseOriginList deduplicates cleanly', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(schemeArb, hostArb, portArb, pathArb).map(
            ([scheme, host, port, path]) => `${scheme}://${host}${port}${path}`,
          ),
          { maxLength: 10 },
        ),
        (urls) => {
          for (const url of urls) {
            const normalized = normalizeOrigin(url);
            expect(normalized).toBeDefined();
            expect(normalizeOrigin(normalized)).toBe(normalized);
          }

          const list = parseOriginList(urls.join(', '));
          expect(new Set(list).size).toBe(list.length);
          for (const item of list) {
            expect(normalizeOrigin(item)).toBe(item);
          }
        },
      ),
      { numRuns: 200, seed: 20261211 },
    );
  });

  it('rejects credentials, trailing paths, queries, and null in parseBrowserOriginHeader', () => {
    const exactOriginArb = fc
      .tuple(schemeArb, hostArb, fc.constantFrom('', ':3000', ':8443'))
      .map(([scheme, host, port]) => `${scheme}://${host}${port}`);

    fc.assert(
      fc.property(exactOriginArb, (origin) => {
        expect(parseBrowserOriginHeader(origin)).toBe(origin);
        expect(parseBrowserOriginHeader(`${origin}/`)).toBeNull();
        expect(parseBrowserOriginHeader(`${origin}/path`)).toBeNull();
        expect(parseBrowserOriginHeader(`${origin}?q=1`)).toBeNull();
        expect(parseBrowserOriginHeader(origin.replace('://', '://user:pass@'))).toBeNull();
        expect(parseBrowserOriginHeader('null')).toBeNull();
        expect(parseBrowserOriginHeader('')).toBeNull();
      }),
      { numRuns: 150, seed: 20261212 },
    );
  });

  it('enforces fail-closed browser write attestation for disallowed origins and non-same-origin Sec-Fetch-Site', () => {
    const allowed = new Set(['https://daoyuan.mayuworld.com', 'http://127.0.0.1:3000']);
    const secFetchArb = fc.constantFrom(null, 'same-origin', 'same-site', 'cross-site', 'none');

    fc.assert(
      fc.property(
        fc.constantFrom(
          null,
          '',
          'null',
          'https://daoyuan.mayuworld.com',
          'https://daoyuan.mayuworld.com/extra',
          'https://evil.example',
        ),
        secFetchArb,
        (origin, secFetchSite) => {
          const headers = new Headers();
          if (origin !== null) headers.set('origin', origin);
          if (secFetchSite !== null) headers.set('sec-fetch-site', secFetchSite);
          const request = new Request('https://daoyuan.mayuworld.com/api/write', {
            method: 'POST',
            headers,
          });
          const result = evaluateBrowserWriteOrigin(request, () => allowed);
          const expectedOk = origin === 'https://daoyuan.mayuworld.com'
            && (secFetchSite === null || secFetchSite === 'same-origin');
          expect(result.ok).toBe(expectedOk);
        },
      ),
      { numRuns: 100, seed: 20261213 },
    );
  });

  it('enforces exact byte limits in readBoundedRequestBody and identity Content-Encoding checks', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ minLength: 0, maxLength: 128 }),
        fc.integer({ min: 0, max: 128 }),
        async (payload, maxBytes) => {
          const request = new Request('https://example.test/upload', {
            method: 'POST',
            body: payload,
          });
          const result = await readBoundedRequestBody(request, maxBytes);
          if (payload.byteLength === 0) {
            expect(result).toBeNull();
          } else if (payload.byteLength <= maxBytes) {
            expect(result).toEqual(payload);
          } else {
            expect(result).toBe('too-large');
          }
        },
      ),
      { numRuns: 100, seed: 20261214 },
    );

    expect(hasIdentityContentEncoding(null)).toBe(true);
    expect(hasIdentityContentEncoding('identity')).toBe(true);
    expect(hasIdentityContentEncoding('IDENTITY')).toBe(true);
    expect(hasIdentityContentEncoding('gzip')).toBe(false);
  });
});
