import { beforeEach, describe, expect, it, vi } from 'vitest';

const getModalCharacterAssetRouteData = vi.hoisted(() => vi.fn());

vi.mock("./character-asset-projection", () => ({
  getModalCharacterAssetRouteData,
}));

import { resolveModalCharacterAssetPage } from "./asset-route";

describe('modal route descriptor resolution', () => {
  beforeEach(() => {
    getModalCharacterAssetRouteData.mockReset();
  });

  it('renders, redirects, and returns not-found from the asset lookup result', async () => {
    const resolution = {
      kind: 'found' as const,
      version: 'v53' as const,
      canonicalName: '林若悠',
      matchedBy: 'name' as const,
      characterAsset: {
        pathname: `/api/v1/catalog/modal/characters/${'c'.repeat(64)}/v53/2.${'a'.repeat(64)}.json`,
        identity: {
          sourceVersion: 'v53' as const,
          generatedAt: '2026-08-07T15:34:40.000Z',
          revision: `sha256:${'a'.repeat(64)}` as const,
        },
      },
      linksAsset: {
        pathname: `/api/v1/catalog/modal/links/${'d'.repeat(64)}/v53.${'b'.repeat(64)}.json`,
        identity: {
          sourceVersion: 'v53' as const,
          generatedAt: '2026-08-07T15:34:40.000Z',
          revision: `sha256:${'b'.repeat(64)}` as const,
        },
      },
    };

    getModalCharacterAssetRouteData
      .mockReturnValueOnce(resolution)
      .mockReturnValueOnce({ ...resolution, matchedBy: 'alias' })
      .mockReturnValueOnce(null);

    await expect(resolveModalCharacterAssetPage(
      { version: 'v53', name: '林若悠' },
    )).resolves.toEqual({ kind: 'render', version: 'v53', data: resolution });
    await expect(resolveModalCharacterAssetPage(
      { version: 'v53', name: '玉灵宫圣女' },
    )).resolves.toEqual({
      kind: 'redirect',
      href: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    await expect(resolveModalCharacterAssetPage(
      { version: 'v53', name: '不存在的人物' },
    )).resolves.toEqual({ kind: 'not-found' });
  });
});
