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

const DIRECTORY = '/api/v1/workshop-lore/directory';

/** The pages of one Workshop entry: its page, embed and Modal transport. */
function entryPages(kind: 'characters' | 'lore', index: number): string[] {
  const path = `/vws/${kind}/${workshopEntryUuid(index)}`;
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
  it('refreshes a changed package, the home, both lists and the discovery documents, and keeps other packages', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, gate)]);
    const edited = { ...sect, body: 'Founded in the first age.' };
    const after = publishWorkshopDatasets(memory, [template(lin, edited), mod(yun, gate)]);

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.pages).toEqual(expect.arrayContaining([
      '/vws',
      '/vws/characters',
      '/vws/lore',
      ...entryPages('characters', 1),
      ...entryPages('lore', 2),
    ]));
    for (const page of [...entryPages('characters', 3), ...entryPages('lore', 4)]) {
      expect(result.pages).not.toContain(page);
    }
    expect(result.routes).toEqual(expect.arrayContaining([
      '/md',
      '/sitemap.xml',
      '/sitemap.md',
      `/api/v1/workshop-entries/lore/${workshopEntryUuid(2)}/releases/1.2.0`,
    ]));
  });

  // Factions holds an entry of each package; the vault, alone in its category, is the unrelated control.
  const guild = workshopLore({ index: 5, title: 'Merchant Guild', category: 'Factions' });
  const vault = workshopLore({ index: 6, title: 'Old Vault', category: 'Archives' });
  const pavilion = workshopLore({ index: 7, title: 'Cloud Pavilion', category: 'Factions' });
  it.each([
    { change: 'a renamed neighbour', mod: [yun, gate, { ...guild, title: 'Sky Guild' }] },
    { change: 'a neighbour with new aliases', mod: [yun, gate, { ...guild, aliases: ['The Guild'] }] },
    { change: 'an added neighbour', mod: [yun, gate, pavilion, guild] },
    { change: 'a neighbour that moved to another category', mod: [yun, gate, { ...guild, category: 'Places' }] },
    { change: 'a removed neighbour', mod: [yun, gate] },
  ])('refreshes the Lore directory and the page, not the transport, of an entry of another package with $change', async ({ mod: documents }) => {
    const before = publishWorkshopDatasets(memory, [template(lin, sect, vault), mod(yun, gate, guild)]);
    const after = publishWorkshopDatasets(memory, [template(lin, sect, vault), mod(...documents)]);

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.routes).toContain(DIRECTORY);
    const [page, ...transport] = entryPages('lore', 2);
    expect(result.pages).toContain(page);
    // The vault's neighbours are unchanged; the template's character neither cites the guild nor steps to it.
    for (const path of [...transport, ...entryPages('lore', 6), ...entryPages('characters', 1)]) {
      expect(result.pages).not.toContain(path);
    }
  });

  it('refreshes the Lore directory but no Lore page of another package when an entry with no neighbour there changes', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, gate)]);
    const after = publishWorkshopDatasets(memory, [template(lin, sect), mod(yun, { ...gate, title: 'Sun Gate' })]);

    const result = await plan(before, after);

    expect(result).toEqual({
      kind: 'scoped',
      pages: [
        '/vws',
        '/vws/characters',
        ...entryPages('characters', 3),
        '/vws/lore',
        ...entryPages('lore', 4),
      ].sort(),
      routes: expect.arrayContaining([DIRECTORY, '/md', '/sitemap.md', '/sitemap.xml']),
    });
  });

  it('keeps every page of an unchanged package when only a character\'s body changes', async () => {
    const datasets = [template(lin, sect), mod(yun, gate)];
    const edited = [template({ ...lin, body: 'Lin guards the northern gate.' }, sect), mod(yun, gate)];
    const [searchBefore, searchAfter] = await Promise.all([
      buildFixtureWorkshopSearch(datasets),
      buildFixtureWorkshopSearch(edited),
    ]);
    // A body is no search field, so both catalogs publish the same search.
    expect(searchAfter.manifest).toBe(searchBefore.manifest);
    const before = publishWorkshopDatasets(memory, datasets, { search: searchBefore });
    const after = publishWorkshopDatasets(memory, edited, { search: searchAfter });

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.pages).toEqual(expect.arrayContaining([
      '/vws',
      '/vws/characters',
      '/vws/lore',
      ...entryPages('characters', 1),
      ...entryPages('lore', 2),
    ]));
    for (const page of [...entryPages('lore', 4), ...entryPages('characters', 3)]) {
      expect(result.pages).not.toContain(page);
    }
  });

  it.each([
    { search: 'published', routes: [DIRECTORY] },
    { search: 'absent', routes: [] },
  ] as const)('refreshes the Lore directory, but no page of another package, on a search-field edit only when a Workshop search is published ($search)', async ({ search, routes }) => {
    const datasets = [template(lin, sect), mod(yun, gate)];
    // A summary is a search field that neither the Lore nor the character index lists.
    const edited = [template(lin, { ...sect, summary: 'A sect above the clouds.' }), mod(yun, gate)];
    const publish = async (fixtures: WorkshopDatasetFixture[]) => publishWorkshopDatasets(
      memory,
      fixtures,
      search === 'published' ? { search: await buildFixtureWorkshopSearch(fixtures) } : {},
    );
    const before = await publish(datasets);
    const after = await publish(edited);

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    expect(result.routes.filter((route) => route === DIRECTORY)).toEqual(routes);
    for (const path of [...entryPages('lore', 4), ...entryPages('characters', 3)]) expect(result.pages).not.toContain(path);
  });

  it('refreshes the Lore directory and both lists, but no entry page, when only the Workshop search changes', async () => {
    const datasets = [template(lin, sect), mod(yun, gate)];
    const [searchBefore, searchAfter] = await Promise.all([
      buildFixtureWorkshopSearch(datasets),
      // A summary is a search field, so only the search differs: every Dataset and index is the same.
      buildFixtureWorkshopSearch([template(lin, { ...sect, summary: 'A sect above the clouds.' }), mod(yun, gate)]),
    ]);
    const before = publishWorkshopDatasets(memory, datasets, { search: searchBefore });
    const after = publishWorkshopDatasets(memory, datasets, { search: searchAfter });

    const result = await plan(before, after);

    await expect(plan(before, after)).resolves.toEqual({
      kind: 'scoped',
      pages: ['/vws', '/vws/characters', '/vws/lore'],
      routes: [DIRECTORY, '/md', '/sitemap.md', '/sitemap.xml'],
    });
  });

  it('refreshes nothing, builtin Modal and embed pages included, when a catalog keeps its Workshop Datasets, character and Lore indexes and search', async () => {
    const datasets = [template(lin, sect), mod(yun, gate)];
    const search = await buildFixtureWorkshopSearch(datasets);
    const before = publishWorkshopDatasets(memory, datasets, { search });
    // Dropping the citation index changes the catalog revision and nothing a Workshop page renders.
    const after = publishWorkshopDatasets(memory, datasets, { search, citations: false });
    expect(after).not.toBe(before);

    // Builtin character pages reference assets by digest, which no Workshop change alters.
    await expect(plan(before, after)).resolves.toEqual({ kind: 'scoped', pages: [], routes: [] });
  });

  it('refreshes a character page of another package whose neighbour changed, but not its embed or Modal transport', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin), mod(gate)]);
    const after = publishWorkshopDatasets(memory, [template(lin), mod(yun, gate)]);

    const result = await plan(before, after);

    expect(result.kind).toBe('scoped');
    if (result.kind !== 'scoped') return;
    const [page, ...transport] = entryPages('characters', 1);
    expect(result.pages).toContain(page);
    for (const path of transport) expect(result.pages).not.toContain(path);
    // Its Dataset changed, so every page of the added character is stale.
    expect(result.pages).toEqual(expect.arrayContaining(entryPages('characters', 3)));
  });

  it('refreshes nothing when the catalogs publish the same Workshop content', async () => {
    const before = publishWorkshopDatasets(memory, [template(lin)]);
    const after = publishWorkshopDatasets(memory, [template(lin)]);

    await expect(plan(before, after)).resolves.toEqual({ kind: 'scoped', pages: [], routes: [] });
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

  it('refreshes cross-package citations after a rename without rereading entry documents', async () => {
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
