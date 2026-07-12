import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { DATASET_INDEX_SCHEMA_VERSION } from '../domain/datasetIndex';
import { findDatasetCharacterByName, loadDatasetIndex, loadFortuneIndex } from './dataset';
import { isDatasetIndex } from './dataset-index';

describe('dataset lookup', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('lazy-loads index and single character modules without self-fetching static files', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('dataset lookup must not self-fetch static data');
    });
    stubGlobal('fetch', fetchMock);

    const character = await findDatasetCharacterByName('v51', '玉灵宫圣女');

    expect(character?.name).toBe('林若悠');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects latest as an invalid runtime version', async () => {
    await expect(findDatasetCharacterByName('latest', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('returns null for blank names without loading a character module', async () => {
    await expect(findDatasetCharacterByName('v51', '   ')).resolves.toBeNull();
  });

  it('strictly validates the generated v2 dataset index contract', async () => {
    const index = await loadDatasetIndex('v52');
    expect(index.schemaVersion).toBe(DATASET_INDEX_SCHEMA_VERSION);
    expect(isDatasetIndex(index, 'v52')).toBe(true);

    expect(isDatasetIndex({ ...index, schemaVersion: 1 }, 'v52')).toBe(false);
    expect(isDatasetIndex({ ...index, sourceVersion: 'v51' }, 'v52')).toBe(false);
    expect(isDatasetIndex({ ...index, unexpected: true }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      ...index,
      stats: { ...index.stats, characterCount: index.stats.characterCount + 1 },
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      ...index,
      characters: [...index.characters].reverse(),
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      ...index,
      characters: index.characters.map((entry, indexPosition) => (
        indexPosition === 0 ? { ...entry, realmTier: 'invalid' } : entry
      )),
    }, 'v52')).toBe(false);
  });

  it('lazy-loads fortune indexes from generated modules without self-fetching static files', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('fortune lookup must not self-fetch static data');
    });
    stubGlobal('fetch', fetchMock);

    const index = await loadFortuneIndex('v52');

    expect(index.stats.fortuneCount).toBe(749);
    expect(index.categories.find((category) => category.id === 'true')?.count).toBe(199);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
