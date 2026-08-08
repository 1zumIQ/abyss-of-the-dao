import { beforeEach, describe, expect, it, vi } from 'vitest';

const getModalCharacterAssetRouteData = vi.hoisted(() => vi.fn());

vi.mock('./character-asset-projection', () => ({
  getModalCharacterAssetRouteData,
}));

import { resolveModalCharacterAssetPage } from './route-resolution';

describe('modal route descriptor resolution', () => {
  beforeEach(() => {
    getModalCharacterAssetRouteData.mockReset();
  });

  it('never loads or hashes Catalog projections when the Worker supplied a descriptor', async () => {
    const resolution = {
      kind: 'found' as const,
      version: 'v53' as const,
      canonicalName: '林若悠',
      matchedBy: 'name' as const,
      characterAsset: {
        pathname: `/_daoyuan/catalog-modal/v53/characters/2.${'a'.repeat(64)}.json`,
        identity: {
          sourceVersion: 'v53' as const,
          generatedAt: '2026-08-07T15:34:40.000Z',
          revision: `sha256:${'a'.repeat(64)}` as const,
        },
      },
      linksAsset: {
        pathname: `/_daoyuan/catalog-modal/v53/links.${'b'.repeat(64)}.json`,
        identity: {
          sourceVersion: 'v53' as const,
          generatedAt: '2026-08-07T15:34:40.000Z',
          revision: `sha256:${'b'.repeat(64)}` as const,
        },
      },
    };

    await expect(resolveModalCharacterAssetPage(
      { version: 'v53', name: '林若悠' },
      { resolution },
    )).resolves.toEqual({ kind: 'render', version: 'v53', data: resolution });
    await expect(resolveModalCharacterAssetPage(
      { version: 'v53', name: '不存在的人物' },
      { resolution: null },
    )).resolves.toEqual({ kind: 'not-found' });
    expect(getModalCharacterAssetRouteData).not.toHaveBeenCalled();
  });
});
