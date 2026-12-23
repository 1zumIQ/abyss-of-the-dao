import { beforeEach, expect, it, vi } from 'vitest';

import { loadWorkshopMaterializedRegistryContext } from '@/platform/registry/materialized-runtime';

import sitemap from './sitemap';

vi.mock('@/platform/registry/materialized-runtime', () => ({ loadWorkshopMaterializedRegistryContext: vi.fn() }));

type RegistryContext = Awaited<ReturnType<typeof loadWorkshopMaterializedRegistryContext>>;

const origin = 'https://daoyuan.example';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const loadContext = vi.mocked(loadWorkshopMaterializedRegistryContext);

/** Answers with one generation, whose directory lists the latest publication first. */
function publish(packages: ReturnType<RegistryContext['query']['listDirectory']>) {
  loadContext.mockResolvedValue({ query: { listDirectory: () => packages } } as RegistryContext);
}

beforeEach(() => {
  vi.stubEnv('PUBLIC_SITE_ORIGIN', origin);
  return () => vi.unstubAllEnvs();
});

it('dates the directory, each package and each publisher by its latest publication', async () => {
  publish([
    { packageId: `mod:${publisherId}.snow`, publisherId, latestPublishedAt: '2026-07-21T00:00:00.000Z' },
    { packageId: 'dlc:daoyuan.winter', publisherId: null, latestPublishedAt: '2026-07-20T00:00:00.000Z' },
    { packageId: `mod:${publisherId}.rain`, publisherId, latestPublishedAt: '2026-07-19T00:00:00.000Z' },
  ]);

  const pages = (await sitemap()).map(({ url, lastModified }) => [url.slice(origin.length), lastModified]);

  expect(pages).toEqual([
    ['/workshop', '2026-07-21T00:00:00.000Z'],
    ['/workshop/zh', '2026-07-21T00:00:00.000Z'],
    [`/workshop/packages/mod%3A${publisherId}.snow`, '2026-07-21T00:00:00.000Z'],
    [`/workshop/zh/packages/mod%3A${publisherId}.snow`, '2026-07-21T00:00:00.000Z'],
    ['/workshop/packages/dlc%3Adaoyuan.winter', '2026-07-20T00:00:00.000Z'],
    ['/workshop/zh/packages/dlc%3Adaoyuan.winter', '2026-07-20T00:00:00.000Z'],
    [`/workshop/packages/mod%3A${publisherId}.rain`, '2026-07-19T00:00:00.000Z'],
    [`/workshop/zh/packages/mod%3A${publisherId}.rain`, '2026-07-19T00:00:00.000Z'],
    [`/workshop/publishers/${publisherId}`, '2026-07-21T00:00:00.000Z'],
    [`/workshop/zh/publishers/${publisherId}`, '2026-07-21T00:00:00.000Z'],
  ]);
});

it('fails instead of publishing an empty inventory when the Registry cannot be read', async () => {
  const unavailable = new Error('Registry unavailable');
  loadContext.mockRejectedValue(unavailable);

  await expect(sitemap()).rejects.toBe(unavailable);
});

it('names no page of a deployment without a public HTTPS origin', async () => {
  vi.stubEnv('PUBLIC_SITE_ORIGIN', 'http://localhost:3001');
  publish([]);

  await expect(sitemap()).rejects.toThrow('public site origin');
});
