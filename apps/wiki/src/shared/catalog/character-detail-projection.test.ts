import { describe, expect, it } from 'vitest';
import { getCharacterDetailRouteData } from './character-detail-projection';
import { createCatalogReader } from '@/shared/catalog/reader';
import { generatedCatalogSource } from '@daoyuan/data/server';

const catalog = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

describe('character detail server projection', () => {
  it('composes canonical detail data with navigation, availability, and lore links', async () => {
    const routeData = await getCharacterDetailRouteData(catalog, 'v51', '林若悠');

    expect(routeData).toMatchObject({
      version: 'v51',
      canonicalName: '林若悠',
      matchedBy: 'name',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData?.charactersForNavigation.length).toBeGreaterThan(1);
    expect(routeData?.loreEntriesForLinks.length).toBeGreaterThan(1);
  });

  it('preserves alias, unknown-character, and invalid-version semantics', async () => {
    await expect(getCharacterDetailRouteData(catalog, 'v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    await expect(getCharacterDetailRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterDetailRouteData(catalog, 'latest', '林若悠')).rejects.toThrow('Invalid version');
  });
});
