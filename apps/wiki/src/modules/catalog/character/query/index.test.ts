import { stubGlobal, unstubAllGlobals } from '@daoyuan/config/testing/environment';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import {
  findDatasetCharacterByName,
  getAllCharacterRouteParams,
  getAllKnownCharacterLinks,
  getCharacterByCanonicalName,
  getCharacterById,
  getCharacterNavigationEntries,
  getCharacterRouteContext,
  getCharacterVersionAvailability,
  getVersionDataset,
  resolveCharacterRouteName,
} from './index';

describe('character query', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('loads a full version dataset from generated modules without self-fetching public data', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('character query must not fetch public data');
    });
    stubGlobal('fetch', fetchMock);

    const dataset = await getVersionDataset('v51');

    expect(dataset.schemaVersion).toBe(2);
    expect(dataset.sourceVersion).toBe('v51');
    expect(dataset.characters).toHaveLength(dataset.stats.characterCount);
    expect(dataset.characters.find((character) => character.name === '林若悠')?.imageSize).toEqual({
      width: expect.any(Number),
      height: expect.any(Number),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-published versions', async () => {
    await expect(getVersionDataset('latest')).rejects.toThrow('Invalid version');
    await expect(resolveCharacterRouteName('bad', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('resolves names and aliases while preserving canonical-only lookup semantics', async () => {
    await expect(resolveCharacterRouteName('v51', '林若悠')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'name',
    });
    await expect(resolveCharacterRouteName('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    await expect(findDatasetCharacterByName('v51', '玉灵宫圣女')).resolves.toMatchObject({
      name: '林若悠',
    });
    await expect(getCharacterByCanonicalName('v51', '玉灵宫圣女')).resolves.toBeNull();
    await expect(resolveCharacterRouteName('v51', '不存在的人物')).resolves.toBeNull();
  });

  it('loads characters by strict numeric IDs', async () => {
    await expect(getCharacterById('v51', 2)).resolves.toMatchObject({
      id: 2,
      name: expect.any(String),
    });
    await expect(getCharacterById('v51', '2x')).resolves.toBeNull();
    await expect(getCharacterById('v51', 'missing')).resolves.toBeNull();
  });

  it('generates canonical static params from published versions only', async () => {
    const params = await getAllCharacterRouteParams();
    const keys = params.map((item) => `${item.version}:${item.name}`);

    expect(new Set(params.map((item) => item.version))).toEqual(new Set(PUBLISHED_VERSION_KEYS));
    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
    expect(new Set(keys).size).toBe(keys.length);
    await expect(getAllCharacterRouteParams({ includeAliases: true })).resolves.toContainEqual({
      version: 'v51',
      name: '玉灵宫圣女',
    });
  });

  it('exposes character-owned navigation and published availability projections', async () => {
    const navigation = await getCharacterNavigationEntries('v51');
    expect(navigation).toContainEqual(expect.objectContaining({ name: '林若悠' }));

    await expect(getCharacterVersionAvailability('玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      versions: expect.arrayContaining(['v51']),
    });

    const links = await getAllKnownCharacterLinks();
    expect(links).toContainEqual(expect.objectContaining({
      name: '林若悠',
      aliases: expect.arrayContaining(['玉灵宫圣女']),
    }));
  });

  it('composes the character-owned route context for scene projections', async () => {
    await expect(getCharacterRouteContext('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      versionsWithCharacter: expect.arrayContaining(['v51']),
      charactersForNavigation: expect.arrayContaining([
        expect.objectContaining({ name: '林若悠' }),
      ]),
    });
    await expect(getCharacterRouteContext('v51', '不存在的人物')).resolves.toBeNull();
  });
});
