import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  DATASET_INDEX_SCHEMA_VERSION,
  findLoreTermSummary,
  isDatasetIndex,
  loadCharacterTermSummary,
  loadDatasetCharacter,
  loadDatasetIndex,
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
  loadFortuneIndex,
  loadLoreEntry,
  loadLoreIndex,
  requireConcreteVersion,
} from './index';
import { datasetIndexCodec } from '@daoyuan/catalog-data/artifacts';
import {
  CATALOG_SEARCH_SCOPES,
  catalogSearchDocumentsCodec,
} from '@daoyuan/catalog/search';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

describe('dataset lookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lazy-loads index and single-character modules without self-fetching static files', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('dataset lookup must not self-fetch static data');
    });
    vi.stubGlobal('fetch', fetchMock);

    const index = await loadDatasetIndex('v51');
    const summary = index.characters.find((character) => character.name === '林若悠');
    expect(summary).toBeDefined();
    const characterFile = await loadDatasetCharacter('v51', summary!.id);

    expect(characterFile.character.name).toBe('林若悠');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loads validated LLM character summaries for server-owned presentation metadata', async () => {
    const index = await loadDatasetIndex('v51');
    const entry = index.characters.find((character) => character.name === '林若悠');
    expect(entry).toBeDefined();
    const { character } = await loadDatasetCharacter('v51', entry!.id);

    await expect(loadCharacterTermSummary('v51', character)).resolves.toBe(
      '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
    );
    await expect(loadCharacterTermSummary('v51', {
      ...character,
      name: '不存在的人物',
    })).rejects.toThrow(
      'Missing validated character summary',
    );
  });

  it('loads validated LLM lore summaries through the same boundary', async () => {
    const { entry } = await loadLoreEntry('v51', 10);

    await expect(findLoreTermSummary('v51', entry)).resolves.toBe(
      '修士修为阶位，分凡境与仙境，直接影响实力差距判断。',
    );

    const { entry: disabledEntry } = await loadLoreEntry('v52', 138);
    await expect(findLoreTermSummary('v52', disabledEntry)).resolves.toBeNull();
  });

  it('rejects aliases such as latest at the registered-version data boundary', () => {
    expect(() => requireConcreteVersion('latest')).toThrow('Invalid version');
  });

  it('accepts only current dataset indexes at the server boundary', async () => {
    const index = await loadDatasetIndex('v52');
    const current = datasetIndexCodec.encode(index);
    expect(DATASET_INDEX_SCHEMA_VERSION).toBe(3);
    expect(isDatasetIndex(current, 'v52')).toBe(true);
    expect(isDatasetIndex({ schemaVersion: 2, ...index }, 'v52')).toBe(false);

    expect(isDatasetIndex({ schemaVersion: 4, data: index }, 'v52')).toBe(false);
    expect(isDatasetIndex({ ...current, data: { ...index, sourceVersion: 'v51' } }, 'v52')).toBe(false);
    expect(isDatasetIndex({ ...current, unexpected: true }, 'v52')).toBe(true);
    expect(isDatasetIndex({
      ...current,
      data: {
        ...index,
        stats: { ...index.stats, characterCount: index.stats.characterCount + 1 },
      },
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      ...current,
      data: { ...index, characters: [...index.characters].reverse() },
    }, 'v52')).toBe(false);
    expect(isDatasetIndex({
      ...current,
      data: {
        ...index,
        characters: index.characters.map((entry, indexPosition) => (
          indexPosition === 0 ? { ...entry, realmTier: 'invalid' } : entry
        )),
      },
    }, 'v52')).toBe(false);
  });

  it('lazy-loads fortune indexes from generated modules without self-fetching static files', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('fortune lookup must not self-fetch static data');
    });
    vi.stubGlobal('fetch', fetchMock);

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

  it('validates generated search manifests and latest scope payload hashes', async () => {
    for (const version of REGISTERED_VERSION_KEYS) {
      const { manifest, resource } = await loadCatalogSearchManifest(version);
      expect(manifest.data.sourceVersion).toBe(version);
      expect(resource.sha256).toMatch(/^sha256:[a-f0-9]{64}$/u);
    }

    const { manifest } = await loadCatalogSearchManifest('v53');
    for (const scope of CATALOG_SEARCH_SCOPES) {
      const [orama, legacy] = await Promise.all([
        loadCatalogSearchArtifact('v53', scope, 'orama'),
        loadCatalogSearchArtifact('v53', scope, 'legacy'),
      ]);
      const decoded = catalogSearchDocumentsCodec.decode(legacy.value);
      expect(orama.sha256).toBe(manifest.data.scopes[scope].artifacts.orama.sha256);
      expect(orama.sha256).toBe(
        `sha256:${createHash('sha256').update(orama.bytes).digest('hex')}`,
      );
      expect(decoded.data.documentSetHash).toBe(
        manifest.data.scopes[scope].documentSetHash,
      );
      expect(decoded.data.documents).toHaveLength(
        manifest.data.scopes[scope].documentCount,
      );
    }
  });
});
