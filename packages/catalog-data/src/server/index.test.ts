import { stubGlobal, unstubAllGlobals } from '@daoyuan/config/testing/environment';
import {
  DATASET_INDEX_SCHEMA_VERSION,
  isDatasetIndex,
  loadDatasetCharacter,
  loadDatasetIndex,
  loadFortuneIndex,
  loadLoreEntry,
  loadLoreIndex,
  requireConcreteVersion,
} from './index';
import { datasetIndexCodec } from '@daoyuan/catalog-data/artifacts';

describe('dataset lookup', () => {
  afterEach(() => {
    unstubAllGlobals();
  });

  it('lazy-loads index and single-character modules without self-fetching static files', async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error('dataset lookup must not self-fetch static data');
    });
    stubGlobal('fetch', fetchMock);

    const index = await loadDatasetIndex('v51');
    const summary = index.characters.find((character) => character.name === '林若悠');
    expect(summary).toBeDefined();
    const characterFile = await loadDatasetCharacter('v51', summary!.id);

    expect(characterFile.character.name).toBe('林若悠');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects aliases such as latest at the registered-version data boundary', () => {
    expect(() => requireConcreteVersion('latest')).toThrow('Invalid version');
  });

  it('decodes legacy and current dataset indexes to the normalized data contract', async () => {
    const index = await loadDatasetIndex('v52');
    expect(DATASET_INDEX_SCHEMA_VERSION).toBe(3);
    expect(isDatasetIndex(datasetIndexCodec.encode(index), 'v52')).toBe(true);
    expect(isDatasetIndex({ schemaVersion: 2, ...index }, 'v52')).toBe(true);

    expect(isDatasetIndex({ schemaVersion: 4, data: index }, 'v52')).toBe(false);
    expect(isDatasetIndex({ schemaVersion: 2, ...index, sourceVersion: 'v51' }, 'v52')).toBe(false);
    expect(isDatasetIndex({ schemaVersion: 2, ...index, unexpected: true }, 'v52')).toBe(true);
    expect(isDatasetIndex({
      schemaVersion: 2,
      ...index,
      stats: { ...index.stats, characterCount: index.stats.characterCount + 1 },
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      schemaVersion: 2,
      ...index,
      characters: [...index.characters].reverse(),
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      schemaVersion: 2,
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

  it('validates lore index and entry artifacts at the same server boundary', async () => {
    const index = await loadLoreIndex('v52');
    expect(index.entries.length).toBeGreaterThan(0);
    const entry = await loadLoreEntry('v52', index.entries[0]!.id);
    expect(entry.entry.id).toBe(index.entries[0]!.id);
  });
});
