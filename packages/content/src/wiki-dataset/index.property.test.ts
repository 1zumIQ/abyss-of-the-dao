import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiDatasetKeys,
} from '@daoyuan/content/wiki-dataset';

const revision = 'a'.repeat(64);
const builtinDataset = { datasetId: 'builtin:v55', source: 'builtin', manifest: revision };
const workshopDataset = { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: revision };
const WORKSHOP_RESOURCES = {
  workshopEntries: revision,
  workshopCharacters: revision,
  workshopLore: revision,
  workshopCitations: revision,
  workshopSearch: { manifest: revision, artifacts: [{ scope: 'lore', kind: 'orama', resource: revision }] },
} as const;
type WorkshopResource = keyof typeof WORKSHOP_RESOURCES;
const RESOURCE_NAMES = Object.keys(WORKSHOP_RESOURCES) as WorkshopResource[];
const DATASET_LISTS = [[], [builtinDataset], [workshopDataset], [builtinDataset, workshopDataset]];

describe('Workshop resources of a catalog', () => {
  // Every subset of the five Workshop resources with every Dataset list.
  const cases = DATASET_LISTS.flatMap((datasets) => Array.from({ length: 2 ** RESOURCE_NAMES.length }, (_, mask) => ({
    datasets,
    present: RESOURCE_NAMES.filter((_, bit) => (mask & (1 << bit)) !== 0),
  })));

  it('for every combination, decodes a catalog exactly when a listed Workshop Dataset brings its entry index and an unlisted one brings nothing', () => {
    expect(cases).toHaveLength(128);
    for (const { datasets, present } of cases) {
      const data = {
        fingerprint: revision,
        datasets,
        ...Object.fromEntries(present.map((name) => [name, WORKSHOP_RESOURCES[name]])),
      };
      const listsWorkshop = datasets.includes(workshopDataset);
      // The character, Lore, citation and search indexes stay optional while
      // older stored catalogs without them are retained.
      const valid = listsWorkshop ? present.includes('workshopEntries') : present.length === 0;

      const decoded = wikiCatalogCodec.safeDecode({ schemaVersion: 1, data });
      expect({ datasets: datasets.length, present, valid: decoded.success }).toEqual({ datasets: datasets.length, present, valid });
      if (!decoded.success) {
        const named = decoded.error.issues.map(({ path }) => String(path.at(-1))).sort();
        expect(named).toEqual(listsWorkshop ? ['workshopEntries'] : [...present].sort());
      }
    }
  });
});

describe('Wiki Dataset keys', () => {
  const revisionArb = fc.string({ unit: fc.constantFrom(...'0123456789abcdef'), minLength: 64, maxLength: 64 });
  const scopeArb = fc.stringMatching(/^[a-z][a-z0-9-]{0,31}$/u);

  it('reads back the kind and revision of every immutable key it builds', () => {
    fc.assert(
      fc.property(revisionArb, scopeArb, fc.constantFrom('catalog', 'dataset', 'entry', 'resource', 'search' as const), (resource, scope, kind) => {
        const key = kind === 'search' ? wikiDatasetKeys.search(resource, scope) : wikiDatasetKeys[kind](resource);
        expect(parseWikiDatasetKey(key)).toEqual({ kind, revision: resource });
        expect(key.startsWith(wikiDatasetKeys.prefix)).toBe(true);
      }),
      { numRuns: 200, seed: 20261224 },
    );
  });

  it('reads no kind from a key whose revision or scope is malformed', () => {
    const badRevisionArb = fc.oneof(
      revisionArb.map((value) => value.toUpperCase()).filter((value) => /[A-F]/u.test(value)),
      revisionArb.map((value) => value.slice(1)),
      revisionArb.map((value) => `${value}0`),
      revisionArb.map((value) => `${value.slice(1)}g`),
    );
    fc.assert(
      fc.property(badRevisionArb, revisionArb, fc.constantFrom('catalog', 'dataset', 'entry', 'resource', 'search' as const), (bad, good, kind) => {
        const key = kind === 'search' ? wikiDatasetKeys.search(bad, 'lore') : wikiDatasetKeys[kind](bad);
        expect(parseWikiDatasetKey(key)).toBeNull();
        expect(parseWikiDatasetKey(wikiDatasetKeys.search(good, 'Lore'))).toBeNull();
        expect(parseWikiDatasetKey(`${wikiDatasetKeys.search(good, 'a'.repeat(33))}`)).toBeNull();
        expect(parseWikiDatasetKey(wikiDatasetKeys.current)).toBeNull();
      }),
      { numRuns: 100, seed: 20261225 },
    );
  });
});
