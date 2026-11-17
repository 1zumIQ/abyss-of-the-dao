import { createHash } from 'node:crypto';

import { beforeAll, describe, expect, it } from 'vitest';

import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { getActiveApplauseCharacterById } from '@daoyuan/content/character/registry';
import {
  parseWikiDatasetKey,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  type WikiDatasetManifest,
} from '@daoyuan/content/wiki-dataset';
import { applauseCharacterIdOfEntry } from '@daoyuan/content/wiki-dataset/identity';
import {
  loadDatasetCharacter,
  loadDatasetIndex,
  loadLoreEntry,
  loadLoreIndex,
} from '@daoyuan/data/server';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const sourceRevision = () => gitRevision;

let datasets: readonly ProducedBuiltinWikiDataset[];

function manifestOf(dataset: ProducedBuiltinWikiDataset): WikiDatasetManifest {
  const value = dataset.resources.find(({ key }) => key === wikiDatasetKeys.dataset(dataset.manifestRevision))?.value;
  const decoded = wikiDatasetManifestCodec.safeDecodeJson(value ?? '');
  if (!decoded.success) throw new Error(`${dataset.datasetId} has no decodable manifest`);
  return decoded.data.data;
}

function dataset(version: string): ProducedBuiltinWikiDataset {
  const found = datasets.find((candidate) => candidate.version === version);
  if (!found) throw new Error(`No Dataset for ${version}`);
  return found;
}

function documentOf(produced: ProducedBuiltinWikiDataset, id: string) {
  const entry = manifestOf(produced).entries.find((candidate) => candidate.id === id);
  const value = produced.resources.find(({ key }) => key === wikiDatasetKeys.entry(entry?.document ?? ''))?.value;
  const decoded = wikiEntryDocumentCodec.safeDecodeJson(value ?? '');
  if (!decoded.success) throw new Error(`${produced.datasetId} has no document for ${id}`);
  return decoded.data.data;
}

beforeAll(async () => {
  datasets = await produceBuiltinWikiDatasets({ sourceRevision });
}, 120_000);

describe('produceBuiltinWikiDatasets', () => {
  it('produces one builtin Dataset per registered version', () => {
    expect(datasets.map(({ datasetId }) => datasetId))
      .toEqual(REGISTERED_VERSION_KEYS.map((version) => `builtin:${version}`));
  });

  it('yields identical bytes and revisions from the same checkout', async () => {
    const digest = (produced: readonly ProducedBuiltinWikiDataset[]) => produced.map((item) => ({
      manifestRevision: item.manifestRevision,
      resources: item.resources.map(({ key, value }) => [key, createHash('sha256').update(value).digest('hex')]),
    }));
    expect(digest(await produceBuiltinWikiDatasets({ sourceRevision }))).toEqual(digest(datasets));
  }, 120_000);

  it('keys every resource by the SHA-256 of its stored bytes', () => {
    for (const produced of datasets) {
      for (const { key, value } of produced.resources) {
        expect(parseWikiDatasetKey(key)?.revision).toBe(createHash('sha256').update(value, 'utf8').digest('hex'));
      }
    }
  });

  it('produces exactly the closure of keys its manifest reaches', () => {
    for (const produced of datasets) {
      const manifest = manifestOf(produced);
      const reached = new Set([
        wikiDatasetKeys.dataset(produced.manifestRevision),
        ...manifest.entries.map(({ document }) => wikiDatasetKeys.entry(document)),
        ...manifest.resources.map(({ resource }) => wikiDatasetKeys.resource(resource)),
        ...manifest.search.map(({ resource, scope }) => wikiDatasetKeys.search(resource, scope)),
      ]);
      expect(new Set(produced.resources.map(({ key }) => key))).toEqual(reached);
      for (const { document } of manifest.entries) {
        const value = produced.resources.find(({ key }) => key === wikiDatasetKeys.entry(document))?.value;
        expect(wikiEntryDocumentCodec.safeDecodeJson(value ?? '').success).toBe(true);
      }
    }
  });

  it('references the Wiki read closure of each version, sharing the changelog', () => {
    const changelogs = new Set<string>();
    for (const produced of datasets) {
      const manifest = manifestOf(produced);
      expect(manifest.presentation).toEqual({ kind: 'builtin', version: produced.version });
      expect(manifest.resources.map(({ name }) => name)).toEqual([
        'changelog', 'dataset-index', 'fortune-index', 'lore-index', 'search-manifest', 'term-summaries',
      ]);
      expect(manifest.search.map(({ scope, kind }) => `${scope}.${kind}`)).toEqual([
        'characters.documents', 'characters.orama',
        'fortunes.documents', 'fortunes.orama',
        'lore.documents', 'lore.orama',
      ]);
      changelogs.add(manifest.resources.find(({ name }) => name === 'changelog')!.resource);
    }
    expect(changelogs.size).toBe(1);
  });

  it('carries one entry per generated character and Lore entry', async () => {
    for (const produced of datasets) {
      const index = await loadDatasetIndex(produced.version);
      const lore = await loadLoreIndex(produced.version);
      const entries = manifestOf(produced).entries;
      expect(entries.filter(({ kind }) => kind === 'character')).toHaveLength(index.stats.characterCount);
      expect(entries.filter(({ kind }) => kind === 'lore')).toHaveLength(lore.stats.loreCount);
      expect(produced.entryCount).toBe(entries.length);
    }
  });

  it('keeps reused numeric IDs apart: 241 is Lore in v51 and a character in v52', () => {
    const lore = documentOf(dataset('v51'), 'wiki:241');
    const character = documentOf(dataset('v52'), 'wiki:241');
    expect(lore).toMatchObject({ kind: 'lore', builtin: { id: 241 } });
    expect(character).toMatchObject({ kind: 'character', builtin: { id: 241 } });
  });

  it('maps only character entries to their permanent applause identity', () => {
    for (const produced of datasets) {
      for (const entry of manifestOf(produced).entries) {
        const characterId = applauseCharacterIdOfEntry(entry);
        if (entry.kind === 'lore') {
          expect(characterId).toBeNull();
        } else {
          expect(getActiveApplauseCharacterById(characterId ?? Number.NaN)?.name).toBe(entry.title);
        }
      }
    }
    const [lore241] = manifestOf(dataset('v51')).entries.filter(({ id }) => id === 'wiki:241');
    const [character241] = manifestOf(dataset('v52')).entries.filter(({ id }) => id === 'wiki:241');
    expect(lore241 && applauseCharacterIdOfEntry(lore241)).toBeNull();
    expect(character241 && applauseCharacterIdOfEntry(character241)).toBe(241);
  });

  it('holds the complete generated record and its builtin source', async () => {
    const produced = dataset('v55');
    const { characters } = await loadDatasetIndex('v55');
    const characterId = characters[0]!.id;
    const character = documentOf(produced, `wiki:${characterId}`);
    const record = (await loadDatasetCharacter('v55', characterId)).character;
    expect(character).toMatchObject({
      kind: 'character',
      title: record.name,
      body: record.rawText,
      images: record.images,
      sources: [{ kind: 'builtin', version: 'v55', gitRevision }],
      facets: { gender: record.gender, realmTier: record.realmTier },
    });
    expect(character.kind === 'character' && character.builtin).toEqual(record);
    expect(character.summary).not.toBe('');

    const { entries } = await loadLoreIndex('v55');
    const loreRecord = (await loadLoreEntry('v55', entries[0]!.id)).entry;
    const lore = documentOf(produced, `wiki:${loreRecord.id}`);
    expect(lore).toMatchObject({ kind: 'lore', title: loreRecord.title.trim(), category: loreRecord.category });
    expect(lore.kind === 'lore' && lore.builtin).toEqual(loreRecord);
  });
});
