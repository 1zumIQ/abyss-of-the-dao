import { describe, expect, it } from 'vitest';

import {
  isManagedImageProviderUrl,
  resolveImageProviderSource,
} from './image-provider';
import { runPromise } from '@daoyuan/effect-kit/run';

describe('image provider resolution', () => {
  it('resolves a Postimg preview through the page original download link', async () => {
    const resolved = await runPromise(resolveImageProviderSource(
      'https://i.postimg.cc/nV1cb8cp/e545aea65f57427b.png',
      {
        readText: async (url) => {
          expect(url.href).toBe('https://postimg.cc/nV1cb8cp');
          return `
            <html>
              <body>
                <a
                  title="1086 x 1448 - PNG 2.6 MB"
                  id="download"
                  href="https://i.postimg.cc/gpCwhdCX/e545aea65f57427b.png"
                >
                  Download original image
                </a>
              </body>
            </html>
          `;
        },
      },
    ));

    expect(resolved.sourceKind).toBe('external');
    expect(resolved.url.href)
      .toBe('https://i.postimg.cc/gpCwhdCX/e545aea65f57427b.png');
  });

  it('keeps free-img and compatibility fallback URLs direct', async () => {
    const context = {
      readText: async () => {
        throw new Error('Direct providers must not fetch a page');
      },
    };

    await expect(runPromise(resolveImageProviderSource(
      'https://free-img.400040.xyz/4/2026/04/25/69ebbf6726ea3.png',
      context,
    ))).resolves.toEqual({
      sourceKind: 'external',
      url: new URL('https://free-img.400040.xyz/4/2026/04/25/69ebbf6726ea3.png'),
    });
    await expect(runPromise(resolveImageProviderSource(
      'https://cdn.daoyuan.mayuworld.com/others/legacy.png',
      context,
    ))).resolves.toEqual({
      sourceKind: 'managed',
      url: new URL('https://cdn.daoyuan.mayuworld.com/others/legacy.png'),
    });
  });

  it('classifies only the exact credential-free Daoyuan CDN origin as managed', async () => {
    const context = {
      readText: async () => {
        throw new Error('Managed providers must not fetch a page');
      },
    };
    const sourceUrl = 'https://cdn.daoyuan.mayuworld.com/characters/image.webp';

    await expect(runPromise(resolveImageProviderSource(sourceUrl, context))).resolves.toEqual({
      sourceKind: 'managed',
      url: new URL(sourceUrl),
    });
    expect(isManagedImageProviderUrl(sourceUrl)).toBe(true);
    expect(isManagedImageProviderUrl(
      'http://cdn.daoyuan.mayuworld.com/characters/image.webp',
    )).toBe(false);
    expect(isManagedImageProviderUrl(
      'https://preview.cdn.example.com/characters/image.webp',
    )).toBe(false);
    expect(isManagedImageProviderUrl(
      'https://user@cdn.daoyuan.mayuworld.com/characters/image.webp',
    )).toBe(false);
  });

  it('fails closed when the Postimg page omits or redirects the original link', async () => {
    await expect(runPromise(resolveImageProviderSource(
      'https://i.postimg.cc/preview/image.png',
      { readText: async () => '<html><body>No download link</body></html>' },
    ))).rejects.toThrow('does not expose an original image');

    await expect(runPromise(resolveImageProviderSource(
      'https://i.postimg.cc/preview/image.png',
      {
        readText: async () => (
          '<a id="download" href="https://example.com/untrusted.png">Download</a>'
        ),
      },
    ))).rejects.toThrow('untrusted original image URL');
  });
});
