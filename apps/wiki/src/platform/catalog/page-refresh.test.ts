// @vitest-environment node

import { beforeEach, describe, expect, it } from 'vitest';

import { wikiDatasetKeys, type WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { createWikiDatasetReader } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import {
  buildFixtureWorkshopSearch,
  MOD_PACKAGE_ID,
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

import { planWikiPageRefresh } from './page-refresh';

const lin = workshopCharacter({ index: 1, title: 'Lin' });
const sect = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions', body: 'Founded long ago.' });
const yun = workshopCharacter({ index: 3, title: 'Yun' });
const gate = workshopLore({ index: 4, title: 'Moon Gate', category: 'Places' });

const template = (...documents: WikiEntryDocument[]): WorkshopDatasetFixture => ({
  packageId: TEMPLATE_PACKAGE_ID,
  title: 'Template Characters',
  documents,
});
const mod = (...documents: WikiEntryDocument[]): WorkshopDatasetFixture => ({
  packageId: MOD_PACKAGE_ID,
  title: 'Sky City',
  documents,
});

/** The pages of one Workshop entry: its page, embed and Modal transport. */
function entryPages(kind: 'characters' | 'lore', index: number): string[] {
  const path = `/${kind}/workshop/${workshopEntryUuid(index)}`;
  return [path, `/embed${path}`, `/modal${path}`];
}

let memory: MemoryWikiDatasetStore;

function plan(previous: string, current: string) {
  return planWikiPageRefresh(
    createWikiDatasetReader({ store: memory }),
    { kind: 'transitions', transitions: [{ previous, current }] },
  );
}

beforeEach(() => {
  memory = createMemoryWikiDatasetStore();
});

describe('planWikiPageRefresh', () => {
  it('refreshes a changed package, both lists and the sitemaps, and keeps other packages', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, gate)]);
    const edited = { ...sect, body: 'Founded in the first age.' };
    const after = publishWorkshopDatasets(memory, [template(lin, edited), mod(yun, gate)]);

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.tags).toContain('wiki:catalog-pin');
    expect(result.pages).toEqual(expect.arrayContaining([
      '/characters/workshop',
      '/lore/workshop',
      ...entryPages('characters', 1),
      ...entryPages('lore', 2),
    ]));
    for (const page of [...entryPages('characters', 3), ...entryPages('lore', 4)]) {
      expect(result.pages).not.toContain(page);
    }
    expect(result.routes).toEqual(expect.arrayContaining([
      '/sitemap.xml',
      '/sitemap.md',
      `/api/v1/workshop-entries/lore/${workshopEntryUuid(2)}/releases/1.2.0`,
    ]));
  });

  it('refreshes every Workshop Lore page when the Lore directory changes', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, gate)]);
    const after = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, { ...gate, title: 'Sun Gate' })]);

    const result = await plan(before, after);

    expect(result.kind === 'scoped' && result.pages).toEqual(expect.arrayContaining(entryPages('lore', 2)));
    // The template's character neither cites the renamed entry nor steps to it.
    expect(result.kind === 'scoped' && result.pages).not.toContain(entryPages('characters', 1)[0]);
  });

  it('refreshes Workshop Lore search pins when the catalog changes but its index does not', async () => {
    const datasets = [template(sect), mod(yun, gate)];
    const search = await buildFixtureWorkshopSearch(datasets);
    const before = publishWorkshopDatasets(memory, datasets, { search });
    const after = publishWorkshopDatasets(memory, [template({ ...sect, body: 'Revised description.' }), mod(yun, gate)], { search });

    const result = await plan(before, after);

    expect(result.kind === 'scoped' && result.pages).toEqual(expect.arrayContaining(entryPages('lore', 4)));
  });

  it('refreshes a character page of another package whose neighbour changed', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin), mod(gate)]);
    const after = publishWorkshopDatasets(memory, [template(lin), mod(yun, gate)]);

    const result = await plan(before, after);

    expect(result.kind === 'scoped' && result.pages).toEqual(expect.arrayContaining([
      ...entryPages('characters', 1),
      ...entryPages('characters', 3),
    ]));
  });

  it('refreshes a page of another package that cites a renamed entry', async () => {
    const citing = {
      ...lin,
      sources: [
        ...lin.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(MOD_PACKAGE_ID), id: yun.id, entryKind: 'character' as const },
      ],
    };
    const before = publishWorkshopDatasets(memory, [template(citing), mod(gate, yun)]);
    const after = publishWorkshopDatasets(memory, [template(citing), mod(gate, { ...yun, title: 'Yun the Elder' })]);

    const result = await plan(before, after);

    expect(result.kind === 'scoped' && result.pages).toEqual(expect.arrayContaining(entryPages('characters', 1)));
  });

  it('refreshes nothing when the catalogs publish the same Workshop content', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin)]);
    const after = publishWorkshopDatasets(memory, [template(lin)]);

    await expect(plan(before, after)).resolves.toEqual({ kind: 'scoped', pages: [], routes: [], tags: [] });
  });

  it('refreshes only the historical edition that cites a changed entry', async () => {
    const older = workshopCharacter({ index: 1, title: 'Lin', version: '1.1.0' });
    const unchanged = { ...template(lin), editions: [
      { ...older, sources: [
        ...older.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(MOD_PACKAGE_ID), id: gate.id, entryKind: 'lore' as const },
      ] },
    ] };
    const before = publishWorkshopDatasets(memory, [unchanged, mod(gate)]);
    const after = publishWorkshopDatasets(memory, [unchanged, mod({ ...gate, title: 'Sun Gate' })]);
    const result = await plan(before, after);
    const path = `/api/v1/workshop-entries/character/${workshopEntryUuid(1)}/releases/`;
    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.routes.filter(route => route.startsWith(path))).toEqual([`${path}1.1.0`]);
    expect(result.pages).not.toContain(entryPages('characters', 1)[0]);
  });

  it('finds citing pages without reading unchanged entry documents', async () => {
    const citesYun = <Document extends WikiEntryDocument>(document: Document): Document => ({
      ...document,
      sources: [
        ...document.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(MOD_PACKAGE_ID), id: yun.id, entryKind: 'character' as const },
      ],
    });
    const citing = { ...template(citesYun(lin)), editions: [citesYun(workshopCharacter({ index: 1, title: 'Lin', version: '1.1.0' }))] };
    const before = publishWorkshopDatasets(memory, [citing, mod(gate, yun)]);
    const after = publishWorkshopDatasets(memory, [citing, mod(gate, { ...yun, title: 'Yun the Elder' })]);

    const start = memory.reads.length;
    const result = await plan(before, after);

    expect(memory.reads.slice(start).filter((key) => key.startsWith(wikiDatasetKeys.entryPrefix))).toEqual([]);
    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.pages).toEqual(expect.arrayContaining(entryPages('characters', 1)));
    // A citing selected document refreshes its entry's editions too.
    expect(result.routes).toEqual(expect.arrayContaining([
      `/api/v1/workshop-entries/character/${workshopEntryUuid(1)}/releases/1.2.0`,
      `/api/v1/workshop-entries/character/${workshopEntryUuid(1)}/releases/1.1.0`,
    ]));
  });

  it('refreshes everything when a citation changes and the catalog has no citation index', async () => {
    const citing = {
      ...lin,
      sources: [
        ...lin.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(MOD_PACKAGE_ID), id: gate.id, entryKind: 'lore' as const },
      ],
    };
    const before = publishWorkshopDatasets(memory, [template(citing), mod(gate)]);
    const after = publishWorkshopDatasets(memory, [template(citing), mod({ ...gate, title: 'Sun Gate' })], { citations: false });

    await expect(plan(before, after)).resolves.toEqual({ kind: 'all' });
  });

  it('refreshes the citers of a removed entry', async () => {
    const citing = {
      ...lin,
      sources: [
        ...lin.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(MOD_PACKAGE_ID), id: gate.id, entryKind: 'lore' as const },
      ],
    };
    const before = publishWorkshopDatasets(memory, [template(citing), mod(yun, gate)]);
    const after = publishWorkshopDatasets(memory, [template(citing), mod(yun)]);

    const result = await plan(before, after);

    expect(result.kind === 'scoped' && result.pages).toEqual(expect.arrayContaining(entryPages('characters', 1)));
  });

  it('refreshes everything when a builtin Dataset changes', async () => {
    const builtin = (manifest: string) => [{ datasetId: 'builtin:v55', source: 'builtin' as const, manifest }];
    const before = publishWorkshopDatasets(memory, [template(lin)], { builtin: builtin('a'.repeat(64)) });
    const after = publishWorkshopDatasets(memory, [template(lin)], { builtin: builtin('b'.repeat(64)) });

    await expect(plan(before, after)).resolves.toEqual({ kind: 'all' });
  });

  it('refreshes everything when a catalog is no longer stored', async () => {
    const after = publishWorkshopDatasets(memory, [template(lin)]);

    await expect(plan('f'.repeat(64), after)).resolves.toEqual({ kind: 'all' });
  });

  it('refreshes everything for a full refresh target', async () => {
    await expect(planWikiPageRefresh(createWikiDatasetReader({ store: memory }), { kind: 'all' }))
      .resolves.toEqual({ kind: 'all' });
  });
});
