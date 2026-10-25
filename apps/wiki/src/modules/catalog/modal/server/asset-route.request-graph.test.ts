import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/data/server', () => {
  throw new Error('Modal request graph imported Catalog Data loaders');
});
vi.mock('@daoyuan/catalog-data/server/catalog', () => {
  throw new Error('Modal request graph imported character projection');
});
vi.mock('@/platform/catalog', () => {
  throw new Error('Modal request graph imported the catalog reader');
});
vi.mock('@daoyuan/catalog-data/server/projection', () => {
  throw new Error('Modal request graph imported projection hashing');
});
vi.mock('node:crypto', () => {
  throw new Error('Modal request graph imported Node crypto');
});

describe('modal asset request graph', () => {
  it('loads and resolves without build-time Catalog or hashing modules', async () => {
    const { getModalCharacterAssetRouteData } = await import(
      '@/modules/catalog/modal/server/asset-route'
    );

    await expect(getModalCharacterAssetRouteData('v53', '林若悠')).resolves.toMatchObject({
      kind: 'found',
      canonicalName: '林若悠',
    });
  });
});
