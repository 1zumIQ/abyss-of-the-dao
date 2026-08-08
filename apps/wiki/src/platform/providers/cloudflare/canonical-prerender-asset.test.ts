import { describe, expect, it, vi } from 'vitest';

import {
  rejectDirectPrerenderAssetRequest,
  serveCanonicalCharacterPrerender,
} from './canonical-prerender-asset';

const pathname = '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';

function createAssets() {
  const fetch = vi.fn(async (request: Request) => {
    const assetPathname = new URL(request.url).pathname;
    if (assetPathname.endsWith('.headers.json')) {
      return new Response(JSON.stringify({
        schemaVersion: 1,
        pathname,
        headers: { Link: '</character.webp>; rel=preload; as="image"' },
      }));
    }
    if (assetPathname.endsWith('.html')) {
      return new Response('<!doctype html>canonical', {
        headers: { 'X-Robots-Tag': 'noindex' },
      });
    }
    if (assetPathname.endsWith('.rsc')) return new Response('0:canonical-rsc');
    return new Response(null, { status: 404 });
  });
  return { assets: { fetch }, fetch };
}

describe('Cloudflare canonical prerender assets', () => {
  it('serves HTML and RSC variants from the private Assets namespace', async () => {
    const provider = createAssets();
    const html = await serveCanonicalCharacterPrerender(
      new Request(`https://wiki.example${pathname}`),
      provider.assets,
    );
    const rsc = await serveCanonicalCharacterPrerender(
      new Request(`https://wiki.example${pathname}?_rsc`, { headers: { RSC: '1' } }),
      provider.assets,
    );

    await expect(html?.text()).resolves.toBe('<!doctype html>canonical');
    expect(html?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(html?.headers.get('Link')).toContain('character.webp');
    expect(html?.headers.get('X-Daoyuan-Prerender')).toBe('ASSET');
    expect(html?.headers.get('X-Robots-Tag')).toBeNull();
    expect(html?.headers.get('Cloudflare-CDN-Cache-Control')).toContain('max-age=31536000');
    expect(html?.headers.get('Vary')).toContain('Accept');
    await expect(rsc?.text()).resolves.toBe('0:canonical-rsc');
    expect(rsc?.headers.get('Content-Type')).toBe('text/x-component');
    expect(provider.fetch).toHaveBeenCalledTimes(4);
  });

  it('leaves negotiated documents and every contextual Flight variant to Vinext', async () => {
    const provider = createAssets();
    const markdown = await serveCanonicalCharacterPrerender(
      new Request(`https://wiki.example${pathname}`, {
        headers: { Accept: 'text/html, text/markdown; q=0.9' },
      }),
      provider.assets,
    );
    const variantHeaders = [
      'Next-Router-State-Tree',
      'Next-Router-Prefetch',
      'Next-Router-Segment-Prefetch',
      'Next-Url',
      'X-Vinext-Interception-Context',
      'X-Vinext-Mounted-Slots',
      'X-Vinext-Rsc-Render-Mode',
      'X-Vinext-Client-Reuse-Manifest',
    ];
    const contextual = await Promise.all(variantHeaders.map((header) => (
      serveCanonicalCharacterPrerender(
        new Request(`https://wiki.example${pathname}?_rsc`, {
          headers: { RSC: '1', [header]: 'context' },
        }),
        provider.assets,
      )
    )));
    const unvalidatedRsc = await serveCanonicalCharacterPrerender(
      new Request(`https://wiki.example${pathname}`, { headers: { RSC: '1' } }),
      provider.assets,
    );

    expect(markdown).toBeNull();
    expect(contextual).toEqual(variantHeaders.map(() => null));
    expect(unvalidatedRsc).toBeNull();
    expect(provider.fetch).not.toHaveBeenCalled();
  });

  it('rejects public access to the private prerender namespace', () => {
    const direct = rejectDirectPrerenderAssetRequest(new Request(
      `https://wiki.example/_daoyuan/prerender${pathname}.html`,
    ));
    const canonical = rejectDirectPrerenderAssetRequest(new Request(
      `https://wiki.example${pathname}`,
    ));

    expect(direct?.status).toBe(404);
    expect(direct?.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(canonical).toBeNull();
  });
});
