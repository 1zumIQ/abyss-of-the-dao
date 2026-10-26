import { describe, expect, it } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { getModalCharacterAssetRouteData } from './asset-route';
import { getAllModalCharacterRouteParams, getModalCharacterRouteData } from './character-projection';
import { getModalLoreRouteData } from './lore-projection';
import { createCatalogReader } from '@/shared/catalog/reader';

const catalog = createCatalogReader({ assetOrigin: () => null });

describe('modal server projection', () => {
  it('preserves found, alias, and missing-version character semantics', async () => {
    await expect(getModalCharacterRouteData(catalog, 'v51', '玉灵宫圣女')).resolves.toMatchObject({
      kind: 'found',
      canonicalName: '林若悠',
      matchedBy: 'alias',
      loreEntriesForLinks: expect.any(Array),
    });
    await expect(getModalCharacterRouteData(catalog, 'v49', '姜梦')).resolves.toMatchObject({
      kind: 'missing-in-version',
      canonicalName: '姜梦',
      versionsWithCharacter: expect.arrayContaining(['v52']),
    });
    await expect(getModalCharacterRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
    await expect(getModalCharacterRouteData(catalog, 'latest', '不存在的人物')).rejects.toThrow('Invalid version');
  });

  it('generates modal params for every published version and known character', async () => {
    const params = await getAllModalCharacterRouteParams(catalog);

    expect(params).toContainEqual({ version: 'v49', name: '璃宫花火' });
    expect(params).toContainEqual({ version: 'v52', name: '璃宫花火' });
    expect(new Set(params.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
  });

  it('projects found route modals as lightweight immutable asset descriptors', async () => {
    const data = await getModalCharacterAssetRouteData('v51', '玉灵宫圣女');

    expect(data).toMatchObject({
      kind: 'found',
      canonicalName: '林若悠',
      matchedBy: 'alias',
      characterAsset: {
        pathname: expect.stringMatching(
          /^\/_daoyuan\/catalog-modal\/v51\/characters\/\d+\.[a-f0-9]{64}\.json$/u,
        ),
        identity: { sourceVersion: 'v51', revision: expect.stringMatching(/^sha256:/u) },
      },
      linksAsset: {
        pathname: expect.stringMatching(
          /^\/_daoyuan\/catalog-modal\/v51\/links\.[a-f0-9]{64}\.json$/u,
        ),
        identity: { sourceVersion: 'v51', revision: expect.stringMatching(/^sha256:/u) },
      },
    });
    expect(data).not.toHaveProperty('character');
    expect(data).not.toHaveProperty('charactersForNavigation');
    expect(data).not.toHaveProperty('loreEntriesForLinks');

    await expect(getModalCharacterAssetRouteData('v49', '姜梦')).resolves.toMatchObject({
      kind: 'missing-in-version',
      canonicalName: '姜梦',
      versionsWithCharacter: expect.arrayContaining(['v52']),
    });
  });

  it('composes lore modal data with all known character links', async () => {
    await expect(getModalLoreRouteData(catalog, 'v51', '境界体系', '10-境界')).resolves.toMatchObject({
      version: 'v51',
      entry: expect.objectContaining({ id: 10, title: '境界' }),
      loreEntries: expect.arrayContaining([
        expect.objectContaining({ id: 10, title: '境界' }),
      ]),
      characterLinks: expect.arrayContaining([
        expect.objectContaining({ name: '林若悠' }),
      ]),
    });
  });
});
