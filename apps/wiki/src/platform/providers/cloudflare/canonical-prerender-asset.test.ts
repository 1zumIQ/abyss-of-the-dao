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
      new Request(`https://wiki.example${pathname}`, { headers: { RSC: '1' } }),
      provider.assets,
    );

    await expect(html?.text()).resolves.toBe('<!doctype html>canonical');
    expect(html?.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(html?.headers.get('Link')).toContain('character.webp');
    expect(html?.headers.get('X-Daoyuan-Prerender')).toBe('ASSET');
    expect(html?.headers.get('X-Robots-Tag')).toBeNull();
    expect(html?.headers.get('Cloudflare-CDN-Cache-Control')).toContain('max-age=31536000');
    await expect(rsc?.text()).resolves.toBe('0:canonical-rsc');
    expect(rsc?.headers.get('Content-Type')).toBe('text/x-component');
    expect(provider.fetch).toHaveBeenCalledTimes(4);
  });

  it('leaves contextual RSC and unknown canonical paths to Vinext', async () => {
    const provider = createAssets();
    const contextual = await serveCanonicalCharacterPrerender(
      new Request(`https://wiki.example${pathname}`, {
        headers: { RSC: '1', 'Next-Url': '/v53/characters' },
      }),
      provider.assets,
    );
    const unknown = await serveCanonicalCharacterPrerender(
      new Request('https://wiki.example/v53/lore'),
      provider.assets,
    );

    expect(contextual).toBeNull();
    expect(unknown).toBeNull();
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
