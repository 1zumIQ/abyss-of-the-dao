// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  });
});

import { GET as getDirectCharacter } from './md/characters/workshop/[entryId]/route';
import { GET as getNegotiatedLore } from './md/negotiated/lore/workshop/[entryId]/route';
import WorkshopPackagePage from './[locale]/(route-modal)/packages/[packageId]/page';
import WorkshopLoreIndexPage from './[locale]/packages/[packageId]/lore/page';
import { WorkshopEntryEmbed, WorkshopEntryModal, WorkshopEntryRoute } from './composition/workshop-entry-route';
import sitemap from './sitemap';
import { GET as getWorkshopSearchResource } from './api/v1/packages/search/[resource]/route';

const NEVER_STORED = { stale: 0, revalidate: 0, expire: 0 };
const entryId = '0198c0de-0000-7000-8000-000000000001';
const packageId = encodeURIComponent('dlc:daoyuan.template_character');

beforeEach(() => {
  cacheLife.mockReset();
});

// This deployment reads its catalog from deployment assets, which hold no Workshop Datasets.
describe('Workshop Dataset routes on deployment assets', () => {
  it.each([
    ['the package gallery', () => WorkshopPackagePage({ params: Promise.resolve({ locale: 'en', packageId }) })],
    ['the Lore list', () => WorkshopLoreIndexPage({ params: Promise.resolve({ locale: 'en', packageId }) })],
    ['a detail page', () => WorkshopEntryRoute({ params: Promise.resolve({ locale: 'en', entryId }), kind: 'character' })],
    ['an embed', () => WorkshopEntryEmbed({ params: Promise.resolve({ locale: 'en', entryId }), kind: 'lore' })],
    ['a Modal slot', () => WorkshopEntryModal({ params: Promise.resolve({ entryId }), kind: 'character' })],
    ['direct Markdown', () => getDirectCharacter(new Request('https://dao.example.com'), { params: Promise.resolve({ entryId }) })],
    ['negotiated Markdown', () => getNegotiatedLore(new Request('https://dao.example.com'), { params: Promise.resolve({ entryId }) })],
  ])('answer %s with a 404 that is never stored', async (_name, render) => {
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
  });

  it('answer a Workshop search resource with an uncached 404', async () => {
    const response = await getWorkshopSearchResource(
      new Request('https://dao.example.com'),
      { params: Promise.resolve({ resource: `manifest.${'a'.repeat(64)}.json` }) },
    );
    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('list nothing extra in the sitemap', async () => {
    const urls = (await sitemap()).map(({ url }) => new URL(url).pathname);
    expect(urls.some((path) => path.startsWith('/packages/') || path.includes('/workshop/'))).toBe(false);
  }, 60_000);
});
