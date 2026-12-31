import { describe, expect, it, vi } from 'vitest';
import { serveWorkshopWikiBrowsing } from './workshop-wiki-browsing';

const origin = 'https://wiki.example';
const entry = '0198c0de-0000-7000-8000-000000000001';
const request = (path: string, method = 'GET') => new Request(new URL(path, origin), { method });
const stored = async () => new Response('stored content', { headers: { 'Cache-Control': 'public, max-age=3600' } });
const flags = (value: boolean) => ({ getBooleanValue: async () => value });

describe('public Workshop Wiki browsing', () => {
  it.each([[true, 204], [false, 404]] as const)('allows a credential-free Tavern visibility check when browsing is %s', async (enabled, status) => {
    const response = await serveWorkshopWikiBrowsing(request('/api/v1/workshop-wiki/visibility', 'HEAD'), flags(enabled), stored);
    expect(response.status).toBe(status);
    expect(response.headers.get('access-control-allow-origin')).toBe('*');
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('prevents downstream caches from retaining an admitted immutable search response', async () => {
    const response = await serveWorkshopWikiBrowsing(request('/api/v1/workshop-search/manifest.json'), flags(true),
      async () => new Response(null, { headers: { 'CDN-Cache-Control': 'public, max-age=31536000, immutable' } }));
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
  });

  it.each([
    '/vws',
    '/vws/characters?package=pack',
    '/zh/vws/lore/',
    `/en/vws/characters/${entry}`,
    `/embed/vws/characters/${entry}`,
    `/zh/modal/vws/lore/${entry}.rsc`,
    '/%76ws/characters.rsc',
    '/vws%2Fcharacters',
    '/vws//characters//',
    '/%ff',
    '/md/vws',
    `/md/vws/lore/${entry}`,
    // Addresses of before `/vws`.
    '/characters/workshop?package=pack',
    `/zh/lore/workshop/${entry}`,
    `/embed/characters/workshop/${entry}`,
    `/modal/lore/workshop/${entry}.rsc`,
    '/characters%2Fworkshop',
    `/md/characters/workshop/${entry}`,
    `/api/v1/workshop-entries/character/${entry}/releases/1.0.0`,
    '/api/v1/workshop-search/manifest.json',
    '/api/v1/workshop-lore/directory',
  ])('closes %s even when the route already has a stored response', async (path) => {
    const response = await serveWorkshopWikiBrowsing(request(path), flags(false), stored);
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    ['missing', undefined],
    ['throwing', { getBooleanValue: async () => { throw new Error('unavailable'); } }],
  ] as const)('keeps browsing closed with a %s binding', async (_case, binding) => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const page = await serveWorkshopWikiBrowsing(request('/vws/characters'), binding, stored);
    const probe = await serveWorkshopWikiBrowsing(request('/api/v1/workshop-wiki/visibility', 'HEAD'), binding, stored);
    expect(page.status).toBe(404);
    expect(probe.status).toBe(404);
    // Both requests met the same cause.
    expect(warnings).toHaveBeenCalledOnce();
  });

  it.each([
    ['/characters/workshop?package=pack', '/vws/characters?package=pack'],
    [`/zh/lore/workshop/${entry}?q=Sky`, `/zh/vws/lore/${entry}?q=Sky`],
    [`/characters/workshop/${entry}.rsc?_rsc=1`, `/vws/characters/${entry}.rsc?_rsc=1`],
  ])('redirects the earlier page address %s, keeping its locale and query', async (path, location) => {
    const dispatch = vi.fn(stored);
    const response = await serveWorkshopWikiBrowsing(request(path), flags(true), dispatch);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(location);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(dispatch).not.toHaveBeenCalled();
  });

  it.each([
    [`/embed/characters/workshop/${entry}?host=a`, `/embed/vws/characters/${entry}?host=a`],
    [`/zh/modal/lore/workshop/${entry}`, `/zh/modal/vws/lore/${entry}`],
    [`/md/lore/workshop/${entry}`, `/md/vws/lore/${entry}`],
    ['/vws/characters', '/vws/characters'],
  ])('serves %s in place', async (path, target) => {
    const dispatch = vi.fn(async (_request: Request) => stored());
    const response = await serveWorkshopWikiBrowsing(request(path), flags(true), dispatch);
    expect(await response.text()).toBe('stored content');
    expect(dispatch.mock.calls[0]![0].url).toBe(`${origin}${target}`);
  });

  it.each(['/sitemap.xml', '/sitemap.md', '/md'])('serves %s without the Workshop while browsing is off', async (path) => {
    const dispatch = vi.fn(async (_request: Request) => stored());
    await serveWorkshopWikiBrowsing(request(path), flags(false), dispatch);
    await serveWorkshopWikiBrowsing(request(path), flags(true), dispatch);
    expect(dispatch.mock.calls.map(([{ url }]) => new URL(url).pathname)).toEqual([`/api/internal/builtin${path}`, path]);
  });

  it.each(['/v54', '/v54/characters/Lin', '/md/v54', '/v54/lore', '/workshop/packages/example'])('serves %s independently of Flagship', async (path) => {
    const getBooleanValue = vi.fn();
    const response = await serveWorkshopWikiBrowsing(request(path), { getBooleanValue }, stored);
    expect(await response.text()).toBe('stored content');
    expect(getBooleanValue).not.toHaveBeenCalled();
  });
});
