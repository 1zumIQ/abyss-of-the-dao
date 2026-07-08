import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import {
  getAllLoreCategoryRouteParams,
  getAllLoreEntryRouteParams,
  getLoreCategoryRouteData,
  getLoreEntryRouteData,
  getLoreIndexRouteData,
} from './lore-data';

describe('server lore data', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('loads lore index data from generated modules without self-fetching public data', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('server lore data must not fetch public data');
    });
    stubGlobal('fetch', fetchMock);

    const data = await getLoreIndexRouteData('v51');

    expect(data.version).toBe('v51');
    expect(data.groups.length).toBeGreaterThan(0);
    expect(data.entries).toContainEqual(expect.objectContaining({ id: 10, category: '境界体系', title: '境界' }));
    expect(data.characterLinks).toContainEqual(expect.objectContaining({ name: '林若悠' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates category and entry static params from canonical lore data', async () => {
    await expect(getAllLoreCategoryRouteParams()).resolves.toContainEqual({
      version: 'v51',
      category: '境界体系',
    });
    await expect(getAllLoreEntryRouteParams()).resolves.toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
    await expect(getAllLoreEntryRouteParams()).resolves.toContainEqual({
      version: 'v52',
      category: '其它底层机制',
      entry: '1-秘境~2F遗迹生成',
    });
  });

  it('resolves canonical category and entry route data', async () => {
    const categoryData = await getLoreCategoryRouteData('v51', '境界体系');
    expect(categoryData).toMatchObject({
      version: 'v51',
      category: '境界体系',
    });
    expect(categoryData?.categoryEntries).toContainEqual(expect.objectContaining({ id: 10, title: '境界' }));

    const entryData = await getLoreEntryRouteData('v51', '境界体系', '10-境界');
    expect(entryData).toMatchObject({
      version: 'v51',
      category: '境界体系',
      entry: expect.objectContaining({ id: 10, title: '境界' }),
    });
    expect(entryData?.nextEntry).toEqual(expect.objectContaining({ title: '神识' }));
  });

  it('resolves canonical lore entry routes whose source entry id is zero', async () => {
    const entryData = await getLoreEntryRouteData('v52', '其它底层机制', '0-NPC人物生成规则');

    expect(entryData).toMatchObject({
      version: 'v52',
      category: '其它底层机制',
      entry: expect.objectContaining({ id: 0, title: 'NPC人物生成规则' }),
    });
  });

  it('returns null for non-canonical lore routes instead of redirecting', async () => {
    await expect(getLoreCategoryRouteData('v51', '不存在分类')).resolves.toBeNull();
    await expect(getLoreEntryRouteData('v51', '势力', '10-境界')).resolves.toBeNull();
    await expect(getLoreEntryRouteData('v51', '境界体系', '10-随便写')).resolves.toBeNull();
    await expect(getLoreEntryRouteData('v51', '境界体系', '999-不存在')).resolves.toBeNull();
  });
});
