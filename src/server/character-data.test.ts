import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { CONCRETE_VERSION_KEYS } from '../config/versions';
import {
  getAllCharacterRouteParams,
  getAllModalCharacterRouteParams,
  getCharacterByCanonicalName,
  getCharacterById,
  getCharacterDetailRouteData,
  getVersionDataset,
  resolveCharacterRouteName,
} from './character-data';

describe('server character data', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('loads a full version dataset from generated modules without self-fetching public data', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('server character data must not fetch public/data');
    });
    stubGlobal('fetch', fetchMock);

    const dataset = await getVersionDataset('v51');

    expect(dataset.schemaVersion).toBe(2);
    expect(dataset.sourceVersion).toBe('v51');
    expect(dataset.characters.length).toBe(dataset.stats.characterCount);
    expect(dataset.characters.some((character) => character.name === '林若悠')).toBe(true);
    expect(dataset.characters.find((character) => character.name === '林若悠')?.imageSize).toEqual({
      width: expect.any(Number),
      height: expect.any(Number),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-concrete versions', async () => {
    await expect(getVersionDataset('latest')).rejects.toThrow('Invalid version');
    await expect(resolveCharacterRouteName('bad', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('resolves canonical names and aliases to the canonical character route target', async () => {
    await expect(resolveCharacterRouteName('v51', '林若悠')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'name',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    await expect(resolveCharacterRouteName('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      character: expect.objectContaining({ name: '林若悠' }),
    });
  });

  it('returns null for missing route names', async () => {
    await expect(resolveCharacterRouteName('v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterByCanonicalName('v51', '玉灵宫圣女')).resolves.toBeNull();
  });

  it('loads an applause character by numeric ID without accepting malformed IDs', async () => {
    await expect(getCharacterById('v51', 2)).resolves.toMatchObject({
      id: 2,
      name: expect.any(String),
    });
    await expect(getCharacterById('v51', '2x')).resolves.toBeNull();
    await expect(getCharacterById('v51', 'missing')).resolves.toBeNull();
  });

  it('generates unique static params for canonical character names only by default', async () => {
    const params = await getAllCharacterRouteParams();
    const keys = params.map((item) => `${item.version}:${item.name}`);

    expect(new Set(params.map((item) => item.version))).toEqual(new Set(CONCRETE_VERSION_KEYS));
    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('enumerates alias route params only when explicitly requested', async () => {
    await expect(getAllCharacterRouteParams({ includeAliases: true })).resolves.toContainEqual({
      version: 'v51',
      name: '玉灵宫圣女',
    });
  });

  it('generates modal params for characters that exist in any concrete version', async () => {
    const params = await getAllModalCharacterRouteParams();
    const keys = params.map((item) => `${item.version}:${item.name}`);

    expect(params).toContainEqual({ version: 'v49', name: '璃宫花火' });
    expect(params).toContainEqual({ version: 'v52', name: '璃宫花火' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('keeps canonical names unique inside each version', async () => {
    for (const version of CONCRETE_VERSION_KEYS) {
      const dataset = await getVersionDataset(version);
      const names = dataset.characters.map((character) => character.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('loads one character plus the canonical navigation index for detail routes', async () => {
    const routeData = await getCharacterDetailRouteData('v51', '林若悠');

    expect(routeData).not.toBeNull();
    if (!routeData) throw new Error('Expected detail route data');
    expect(routeData).toMatchObject({
      version: 'v51',
      canonicalName: '林若悠',
      matchedBy: 'name',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData.charactersForNavigation.length).toBeGreaterThan(1);
    expect(routeData.charactersForNavigation[0]).toEqual(
      expect.objectContaining({
        id: expect.any(Number),
        name: expect.any(String),
        aliases: expect.any(Array),
      }),
    );
    expect(routeData.loreEntriesForLinks.length).toBeGreaterThan(1);
    expect(routeData.loreEntriesForLinks[0]).toEqual(
      expect.objectContaining({
        id: expect.any(Number),
        category: expect.any(String),
        title: expect.any(String),
        keys: expect.any(Array),
      }),
    );
  });

  it('resolves aliases to canonical detail route data without adding alias navigation entries', async () => {
    const routeData = await getCharacterDetailRouteData('v51', '玉灵宫圣女');

    expect(routeData).not.toBeNull();
    if (!routeData) throw new Error('Expected detail route data');
    expect(routeData).toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      character: expect.objectContaining({ name: '林若悠' }),
    });
    expect(routeData.charactersForNavigation).toContainEqual(
      expect.objectContaining({ name: '林若悠' }),
    );
    expect(routeData.charactersForNavigation).not.toContainEqual(
      expect.objectContaining({ name: '玉灵宫圣女' }),
    );
  });

  it('returns null for missing detail route data and rejects invalid versions', async () => {
    await expect(getCharacterDetailRouteData('v51', '不存在的人物')).resolves.toBeNull();
    await expect(getCharacterDetailRouteData('latest', '林若悠')).rejects.toThrow('Invalid version');
  });
});
