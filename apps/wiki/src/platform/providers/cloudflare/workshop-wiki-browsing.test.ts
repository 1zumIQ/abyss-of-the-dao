import { describe, expect, it, vi } from 'vitest';
import { serveWorkshopWikiBrowsing } from './workshop-wiki-browsing';

const origin = 'https://wiki.example';
const entry = '0198c0de-0000-7000-8000-000000000001';
const request = (path: string, method = 'GET') => new Request(new URL(path, origin), { method });
const stored = async () => new Response('stored content', { headers: { 'Cache-Control': 'public, max-age=3600' } });
const flags = (value: boolean) => ({ getBooleanValue: async () => value });

describe('public Workshop Wiki browsing', () => {
  it('prevents downstream caches from retaining an admitted immutable search response', async () => {
    const response = await serveWorkshopWikiBrowsing(request('/api/v1/workshop-search/manifest.json'), flags(true),
      async () => new Response(null, { headers: { 'CDN-Cache-Control': 'public, max-age=31536000, immutable' } }));
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
  });

  it.each([
    '/characters/workshop?package=pack',
    '/zh/lore/workshop/',
    `/en/characters/workshop/${entry}`,
    `/lore/workshop/${entry}`,
    `/embed/characters/workshop/${entry}`,
    `/zh/modal/lore/workshop/${entry}.rsc`,
    '/%63haracters/workshop.rsc',
    '/characters%2Fworkshop',
    '/characters//workshop//',
    '/%ff',
    `/md/characters/workshop/${entry}`,
    `/md/negotiated/lore/workshop/${entry}`,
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
    const page = await serveWorkshopWikiBrowsing(request('/characters/workshop'), binding, stored);
    const probe = await serveWorkshopWikiBrowsing(request('/api/v1/workshop-wiki/visibility', 'HEAD'), binding, stored);
    expect(page.status).toBe(404);
    expect(probe.status).toBe(404);
  });

  it.each(['/v54', '/v54/characters/Lin', '/v54/lore', '/workshop/packages/example'])('serves %s independently of Flagship', async (path) => {
    const getBooleanValue = vi.fn();
    const response = await serveWorkshopWikiBrowsing(request(path), { getBooleanValue }, stored);
    expect(await response.text()).toBe('stored content');
    expect(getBooleanValue).not.toHaveBeenCalled();
  });
});
