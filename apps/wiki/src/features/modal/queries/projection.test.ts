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
      loreEntriesForLinks: expect.any(Array),
    });
    await expect(getModalCharacterRouteData(catalog, 'v49', '姜梦')).resolves.toMatchObject({
      kind: 'missing-in-version',
      canonicalName: '姜梦',
      versionsWithCharacter: expect.arrayContaining(['v52']),
    });
    await expect(getModalCharacterRouteData(catalog, 'v51', '不存在的人物')).resolves.toBeNull();
  });

  it('links a lore entry to the characters of its version', async () => {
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

  it('leaves a character that another version introduced unlinked, as the entry page does', async () => {
    const link = expect.objectContaining({ name: '白玖' });
    const introduced = await getModalLoreRouteData(catalog, 'v54', '境界体系', '10-境界');
    const earlier = await getModalLoreRouteData(catalog, 'v49', '境界体系', '10-境界');

    expect(introduced?.characterLinks).toEqual(expect.arrayContaining([link]));
    expect(earlier?.characterLinks).not.toEqual(expect.arrayContaining([link]));
  });
});
