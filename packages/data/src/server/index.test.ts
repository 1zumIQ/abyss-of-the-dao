import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  generatedCatalogSource,
  loadDatasetCharacter,
  loadDatasetIndex,
  loadFortuneIndex,
  loadLoreEntry,
  loadLoreIndex,
} from './index';
import { findLoreTermSummary, loadCharacterTermSummary } from './catalog';
import {
  CATALOG_SEARCH_SCOPES,
  catalogSearchDocumentsCodec,
} from '@daoyuan/content/search';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { datasetCharacterCodec, datasetIndexCodec } from '@daoyuan/data/artifacts';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

describe('dataset lookup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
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

  it('preserves generated-data decoding issues for the application failure reporter', async () => {
    const invalid = datasetIndexCodec.safeDecode({ schemaVersion: 999, data: {} });
    if (invalid.success) throw new Error('Expected the unsupported generated-data version to fail decoding');
    vi.spyOn(datasetIndexCodec.decodedSchema, 'safeParse').mockReturnValueOnce(invalid);
    await expect(loadDatasetIndex('v51')).rejects.toMatchObject({
      message: 'Invalid dataset index for v51',
      reason: 'decode-failed',
      cause: invalid.error,
    });
  });

  it('records expected and actual versions after successful decoding without the dataset contents', async () => {
    const index = await loadDatasetIndex('v51');
    const mismatched = datasetIndexCodec.encode({ ...index, sourceVersion: 'v52' });
    vi.spyOn(datasetIndexCodec.decodedSchema, 'safeParse').mockReturnValueOnce({ success: true, data: mismatched });
    const error: unknown = await loadDatasetIndex('v51').catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      message: 'Invalid dataset index for v51', reason: 'identity-mismatch',
      expected: { sourceVersion: 'v51' }, actual: { sourceVersion: 'v52' },
    });
    expect(JSON.stringify(error)).not.toContain(index.characters[0]!.name);
  });

  it('records a decoded character ID mismatch without the character contents', async () => {
    const index = await loadDatasetIndex('v51');
    const id = index.characters[0]!.id;
    const file = await loadDatasetCharacter('v51', id);
    const mismatched = datasetCharacterCodec.encode({ ...file, character: { ...file.character, id: id + 1 } });
    vi.spyOn(datasetCharacterCodec.decodedSchema, 'safeParse').mockReturnValueOnce({ success: true, data: mismatched });
    const error: unknown = await loadDatasetCharacter('v51', id).catch((failure: unknown) => failure);
    expect(error).toMatchObject({
      message: `Invalid dataset character ${id} for v51`, reason: 'identity-mismatch',
      expected: { sourceVersion: 'v51', id }, actual: { sourceVersion: 'v51', id: id + 1 },
    });
    expect(JSON.stringify(error)).not.toContain(file.character.name);
  });

  it('loads validated LLM character summaries for server-owned presentation metadata', async () => {
    const index = await loadDatasetIndex('v51');
    const entry = index.characters.find((character) => character.name === '林若悠');
    expect(entry).toBeDefined();
    const { character } = await loadDatasetCharacter('v51', entry!.id);

    await expect(loadCharacterTermSummary(generatedCatalogSource, 'v51', character)).resolves.toBe(
      '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
    );
    await expect(loadCharacterTermSummary(generatedCatalogSource, 'v51', {
      ...character,
      name: '不存在的人物',
    })).rejects.toThrow(
      'Missing validated character summary',
    );
  });

  it('loads validated LLM lore summaries through the same boundary', async () => {
    const { entry } = await loadLoreEntry('v51', 10);

    await expect(findLoreTermSummary(generatedCatalogSource, 'v51', entry)).resolves.toBe(
      '修士修为阶位，分凡境与仙境，直接影响实力差距判断。',
    );

    const { entry: disabledEntry } = await loadLoreEntry('v52', 138);
    await expect(findLoreTermSummary(generatedCatalogSource, 'v52', disabledEntry)).resolves.toBeNull();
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
      const { manifest, resource } = await generatedCatalogSearchAssets.loadManifest(version);
      expect(manifest.data.sourceVersion).toBe(version);
      expect(resource.sha256).toMatch(/^sha256:[a-f0-9]{64}$/u);
    }

    const { manifest } = await generatedCatalogSearchAssets.loadManifest('v53');
    for (const scope of CATALOG_SEARCH_SCOPES) {
      const [orama, legacy] = await Promise.all([
        generatedCatalogSearchAssets.loadArtifact('v53', scope, 'orama', undefined, manifest),
        generatedCatalogSearchAssets.loadArtifact('v53', scope, 'legacy', undefined, manifest),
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
