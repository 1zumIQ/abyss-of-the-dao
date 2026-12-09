import { describe, expect, it } from 'vitest';

import { wikiCatalogCodec, wikiCurrentPointerCodec, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import type { ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';

import { seedWikiDatasets } from './seed-wiki-datasets';

function dataset(version: 'v53' | 'v54', manifest: string): ProducedBuiltinWikiDataset {
  return {
    datasetId: `builtin:${version}`,
    version,
    manifestRevision: manifest,
    entryCount: 1,
    resources: [
      { key: wikiDatasetKeys.dataset(manifest), value: `manifest ${version}` },
      { key: wikiDatasetKeys.entry(manifest.replace(/^./u, 'e')), value: `entry ${version}` },
    ],
  };
}

const first = [dataset('v53', 'a'.repeat(64)), dataset('v54', 'b'.repeat(64))];

/** A local namespace and its seed marker; `writes` records each put in order. */
function localState() {
  const values = new Map<string, string>();
  const state = {
    values,
    writes: [] as string[],
    marker: null as string | null,
    resets: 0,
    target: {
      namespace: {
        get: async (key: string) => values.get(key) ?? null,
        put: async (key: string, value: string) => {
          state.writes.push(key);
          values.set(key, value);
        },
      },
      readSeeded: async () => state.marker,
      writeSeeded: async (catalog: string) => { state.marker = catalog; },
      resetPointer: async () => { state.resets += 1; },
    },
  };
  return state;
}

function pointedCatalog(values: ReadonlyMap<string, string>) {
  const { catalog } = wikiCurrentPointerCodec.decodeJson(values.get(wikiDatasetKeys.current)!).data;
  return { revision: catalog, ...wikiCatalogCodec.decodeJson(values.get(wikiDatasetKeys.catalog(catalog))!).data };
}

describe('local Wiki Dataset seeding', () => {
  it('writes every value before the catalog that lists the Datasets and the pointer copy that names it', async () => {
    const local = localState();
    const outcome = await seedWikiDatasets(first, local.target);

    expect(outcome.seeded).toBe(true);
    const catalog = pointedCatalog(local.values);
    expect(catalog.revision).toBe(outcome.catalog);
    expect(catalog.datasets).toEqual([
      { datasetId: 'builtin:v53', source: 'builtin', manifest: 'a'.repeat(64) },
      { datasetId: 'builtin:v54', source: 'builtin', manifest: 'b'.repeat(64) },
    ]);
    for (const { resources } of first) {
      for (const { key, value } of resources) expect(local.values.get(key)).toBe(value);
    }
    expect(local.writes.slice(-2)).toEqual([wikiDatasetKeys.catalog(outcome.catalog), wikiDatasetKeys.current]);
  });

  it('resets the pointer object so it adopts the new catalog, and records it', async () => {
    const local = localState();
    const { catalog } = await seedWikiDatasets(first, local.target);

    expect(local.resets).toBe(1);
    expect(local.marker).toBe(catalog);
  });

  it('changes nothing when the catalog last seeded is still stored', async () => {
    const local = localState();
    await seedWikiDatasets(first, local.target);
    // A local publication may have moved the pointer copy since; it stays.
    local.values.set(wikiDatasetKeys.current, 'published locally');
    local.writes.length = 0;

    await expect(seedWikiDatasets(first, local.target)).resolves.toMatchObject({ seeded: false });
    expect(local.writes).toEqual([]);
    expect(local.resets).toBe(1);
    expect(local.values.get(wikiDatasetKeys.current)).toBe('published locally');
  });

  it.each([
    ['the content changed', [dataset('v53', 'a'.repeat(64)), dataset('v54', 'c'.repeat(64))], false],
    ['the local state lost the catalog', first, true],
  ] as const)('seeds again when %s', async (_case, next, wipe) => {
    const local = localState();
    const seeded = await seedWikiDatasets(first, local.target);
    if (wipe) local.values.clear();

    const again = await seedWikiDatasets(next, local.target);
    expect(again.seeded).toBe(true);
    expect(local.resets).toBe(2);
    expect(pointedCatalog(local.values).revision).toBe(again.catalog);
    expect(again.catalog === seeded.catalog).toBe(wipe);
  });
});
