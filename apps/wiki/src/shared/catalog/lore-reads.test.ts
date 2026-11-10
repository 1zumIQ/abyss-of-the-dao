import { afterEach, describe, expect, it, vi } from 'vitest';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { createCatalogReader } from './reader';
import { generatedCatalogSource } from '@daoyuan/data/server';

const {
  getAllLoreCategoryRouteParams,
  getAllLoreEntryRouteParams,
  getLoreCategoryData,
  getLoreEntryData,
  getLoreIndexData,
} = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

describe('lore query', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads lore-owned index data without self-fetching public data', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('lore query must not fetch public data');
    });
    vi.stubGlobal('fetch', fetchMock);

    const data = await getLoreIndexData('v51');

    expect(data.version).toBe('v51');
    expect(data.groups.length).toBeGreaterThan(0);
    expect(data.entries).toContainEqual(expect.objectContaining({
      id: 10,
      category: '境界体系',
      title: '境界',
    }));
    expect(data.entries[0]).not.toHaveProperty('searchText');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates canonical category and entry params from published lore data', async () => {
    const categoryParams = await getAllLoreCategoryRouteParams();
    const entryParams = await getAllLoreEntryRouteParams();

    expect(new Set(categoryParams.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
    expect(new Set(entryParams.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
    expect(categoryParams).toContainEqual({
      version: 'v51',
      category: '境界体系',
    });
    expect(entryParams).toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
    expect(entryParams).toContainEqual({
      version: 'v52',
      category: '其它底层机制',
      entry: '1-秘境~2F遗迹生成',
    });
  });

  it('resolves canonical category and entry data with neighboring navigation', async () => {
    await expect(getLoreCategoryData('v51', '境界体系')).resolves.toMatchObject({
      version: 'v51',
      category: '境界体系',
      categoryEntries: expect.arrayContaining([
        expect.objectContaining({ id: 10, title: '境界' }),
      ]),
    });

    await expect(getLoreEntryData('v51', '境界体系', '10-境界')).resolves.toMatchObject({
      version: 'v51',
      category: '境界体系',
      entry: expect.objectContaining({ id: 10, title: '境界' }),
      nextEntry: expect.objectContaining({ title: '神识' }),
    });
    await expect(getLoreEntryData(
      'v52',
      '其它底层机制',
      '0-NPC人物生成规则',
    )).resolves.toMatchObject({
      entry: expect.objectContaining({ id: 0, title: 'NPC人物生成规则' }),
    });
  });

  it('returns null for non-canonical lore routes', async () => {
    await expect(getLoreCategoryData('v51', '不存在分类')).resolves.toBeNull();
    await expect(getLoreEntryData('v51', '势力', '10-境界')).resolves.toBeNull();
    await expect(getLoreEntryData('v51', '境界体系', '10-随便写')).resolves.toBeNull();
    await expect(getLoreEntryData('v51', '境界体系', '999-不存在')).resolves.toBeNull();
  });
});
