import { describe, expect, it } from 'vitest';
import { getModalCharacterRouteData } from './character-projection';
import { getModalLoreRouteData } from './lore-projection';
import { createCatalogReader } from '@/shared/catalog/reader';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';

const catalog = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

describe('modal server projection', () => {
  it('preserves found, alias, and missing-version character semantics', async () => {
    await expect(getModalCharacterRouteData(catalog, 'v51', '玉灵宫圣女')).resolves.toMatchObject({
      kind: 'found',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    await expect(getModalCharacterRouteData(catalog, 'v49', '姜梦')).resolves.toMatchObject({
      kind: 'missing-in-version',
      canonicalName: '姜梦',
      versionsWithCharacter: expect.arrayContaining(['v52']),
    });
    await expect(getModalCharacterRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
  });

  it('steps through the whole version but links only the characters the body names', async () => {
    const found = await getModalCharacterRouteData(catalog, 'v51', '林若悠');
    if (found?.kind !== 'found') throw new Error('Fixture character is missing');

    const navigation = await catalog.getCharacterNavigationEntries('v51');
    expect(found.charactersForNavigation).toEqual(navigation);
    expect(found.bodyLinks.characters.length).toBeLessThan(navigation.length);
  });

  it('gives a lore entry only the characters and Lore its body names', async () => {
    const data = await getModalLoreRouteData(catalog, 'v54', '宗门体系', '5-仙界关键人物');
    expect(data?.entry).toMatchObject({ id: 5, title: '仙界关键人物' });
    const body = data!.entry.rawText;
    const named = (terms: readonly string[]) => terms.some((term) => term && body.includes(term));

    const navigation = await catalog.getCharacterNavigationEntries('v54');
    const { entries } = await catalog.getLoreIndexData('v54');
    expect(data!.bodyLinks.characters.map(({ name }) => name))
      .toEqual(navigation.filter(({ name, aliases }) => named([name, ...aliases])).map(({ name }) => name));
    expect(data!.bodyLinks.lore.map(({ id }) => id))
      .toEqual(entries.filter(({ title, keys }) => named([title, ...keys])).map(({ id }) => id));
  });

  it('leaves a character that another version introduced unlinked, as the entry page does', async () => {
    const link = expect.objectContaining({ name: '白玖' });
    const introduced = await getModalLoreRouteData(catalog, 'v54', '宗门体系', '5-仙界关键人物');
    const earlier = await getModalLoreRouteData(catalog, 'v49', '宗门体系', '5-仙界关键人物');

    expect(earlier?.entry.rawText).toContain('白玖');
    expect(introduced?.bodyLinks.characters).toEqual(expect.arrayContaining([link]));
    expect(earlier?.bodyLinks.characters).not.toEqual(expect.arrayContaining([link]));
  });
});
