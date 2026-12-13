import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { resolveImageProviderSource } from './image-provider';
import { runPromise } from '@daoyuan/effect-kit/run';

const pageIdArb = fc.stringMatching(/^[A-Za-z0-9]{1,10}$/u);
/** Download links a Postimg page could carry, trusted or not. */
const hrefArb = fc.oneof(
  fc.tuple(
    fc.constantFrom('https://', 'http://', '//', 'javascript:', 'data:image/png;base64,', ''),
    fc.constantFrom('i.postimg.cc', 'postimg.cc', 'i.postimg.cc.evil.test', 'evil.test', 'I.POSTIMG.CC', 'user@i.postimg.cc'),
    fc.constantFrom('', ':8443'),
    fc.constantFrom('/x/a.png', '/../a.png', '?a', ''),
  ).map((parts) => parts.join('')),
  fc.string({ maxLength: 24 }),
);

function page(href: string, id: string): string {
  return `<html><body><a id="${id}" href="${href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">original</a></body></html>`;
}

describe('Postimg source resolution', () => {
  it('fetches only the Postimg page and resolves only to an HTTPS Postimg image', async () => {
    await fc.assert(
      fc.asyncProperty(pageIdArb, hrefArb, fc.constantFrom('download', 'other'), async (pageId, href, linkId) => {
        const fetched: string[] = [];
        let resolved: URL | undefined;
        try {
          resolved = (await runPromise(resolveImageProviderSource(`https://i.postimg.cc/${pageId}/a.png`, {
            readText: (url) => {
              fetched.push(url.href);
              return Promise.resolve(page(href, linkId));
            },
          }))).url;
        } catch {
          resolved = undefined;
        }
        expect(fetched).toEqual([`https://postimg.cc/${pageId}`]);
        if (resolved !== undefined) {
          expect(linkId).toBe('download');
          expect(resolved.protocol).toBe('https:');
          expect(resolved.hostname).toBe('i.postimg.cc');
        }
      }),
      { numRuns: 200, seed: 20261208 },
    );
  });

  it('keeps every URL of another host as it is, without fetching a page', async () => {
    await fc.assert(
      fc.asyncProperty(fc.webUrl({ withQueryParameters: true, withFragments: true }), async (sourceUrl) => {
        fc.pre(new URL(sourceUrl).hostname !== 'i.postimg.cc');
        const resolved = await runPromise(resolveImageProviderSource(sourceUrl, {
          readText: () => Promise.reject(new Error('Direct sources must not fetch a page')),
        }));
        expect(resolved.url.href).toBe(new URL(sourceUrl).href);
      }),
      { numRuns: 200, seed: 20261209 },
    );
  });
});
