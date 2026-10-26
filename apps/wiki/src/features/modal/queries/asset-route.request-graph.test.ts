import { describe, expect, it, vi } from 'vitest';

vi.mock('@daoyuan/data/server', () => {
  throw new Error('Modal request graph imported Catalog Data loaders');
});
vi.mock('@/shared/catalog/reader', () => {
  throw new Error('Modal request graph imported character projection');
});
vi.mock('@/shared/catalog/projection-resource', () => {
  throw new Error('Modal request graph imported projection hashing');
});
vi.mock('node:crypto', () => {
  throw new Error('Modal request graph imported Node crypto');
});

describe('modal asset request graph', () => {
  it('loads and resolves without build-time Catalog or hashing modules', async () => {
    const { getModalCharacterAssetRouteData } = await import(
      "./asset-route"
    );

    await expect(getModalCharacterAssetRouteData('v53', '林若悠')).resolves.toMatchObject({
      kind: 'found',
      canonicalName: '林若悠',
    });
  });
});
