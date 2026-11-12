import { describe, expect, it } from 'vitest';
import { getCharacterDetailRouteData, getCharacterPageRouteData } from './character-detail-projection';
import { createCatalogReader } from '@/shared/catalog/reader';
import { generatedCatalogSource } from '@daoyuan/data/server';
import { characterPath } from '@daoyuan/content/character/routes';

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

  it('steps a page to the canonical pages of the neighbours in the version order', async () => {
    const navigation = await catalog.getCharacterNavigationEntries('v51');
    const [first, second, third] = navigation;
    const routeData = await getCharacterPageRouteData(catalog, 'v51', second!.name);

    expect(routeData?.neighbours).toEqual({
      previous: { name: first!.name, path: characterPath('v51', first!.name) },
      next: { name: third!.name, path: characterPath('v51', third!.name) },
    });
    await expect(getCharacterPageRouteData(catalog, 'v51', first!.name))
      .resolves.toMatchObject({ neighbours: { previous: null } });
  });

  it('gives a page only the characters and Lore entries its body names', async () => {
    const routeData = await getCharacterPageRouteData(catalog, 'v51', '林若悠');
    const body = routeData!.character.rawText;
    const [navigation, lore] = await Promise.all([
      catalog.getCharacterNavigationEntries('v51'),
      catalog.getLoreIndexData('v51'),
    ]);

    expect(routeData!.characterLinks.length).toBeLessThan(navigation.length);
    expect(routeData!.loreEntriesForLinks.length).toBeLessThan(lore.entries.length);
    for (const character of routeData!.characterLinks) {
      expect([character.name, ...character.aliases].some((term) => term && body.includes(term))).toBe(true);
    }
    for (const entry of routeData!.loreEntriesForLinks) {
      expect([entry.title, ...entry.keys].some((term) => term && body.includes(term))).toBe(true);
    }
    // Every entry the body names stays linkable.
    for (const entry of lore.entries) {
      if ([entry.title, ...entry.keys].some((term) => term && body.includes(term))) {
        expect(routeData!.loreEntriesForLinks).toContainEqual(expect.objectContaining({ id: entry.id }));
      }
    }
  });

  it('preserves alias, unknown-character, and invalid-version semantics', async () => {
    await expect(getCharacterDetailRouteData(catalog, 'v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    await expect(getCharacterDetailRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterPageRouteData(catalog, 'v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    await expect(getCharacterPageRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterDetailRouteData(catalog, 'latest', '林若悠')).rejects.toThrow('Invalid version');
  });
});
