import { describe, expect, it } from 'vitest';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  projectWikiWorkshopCitationIndex,
  wikiEntryDocumentCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiEntryDocument,
} from '@daoyuan/content/wiki-dataset';

const revision = 'a'.repeat(64);
const entryId = '0198c0de-0000-7000-8000-000000000001';
const releaseId = '0198c0de-0000-7000-8000-000000000002';

// Literal v1 bytes: these lineages are stored in KV and PostgreSQL.
const documentV1 = `{"schemaVersion":1,"data":{"id":"workshop:${entryId}","kind":"lore","title":"Moon Gate","aliases":["Gate"],"keywords":[],"summary":"A gate.","body":"# Moon Gate","images":[],"sources":[{"kind":"workshop","releaseId":"${releaseId}","entryId":"${entryId}","version":"1.2.0"}],"category":"places"}}`;
const manifestV1 = `{"schemaVersion":1,"data":{"datasetId":"workshop:dlc:daoyuan.pack","presentation":{"kind":"workshop","packageId":"dlc:daoyuan.pack","title":"Pack"},"entries":[{"id":"workshop:${entryId}","kind":"lore","title":"Moon Gate","aliases":[],"category":"places","document":"${revision}","source":{"kind":"workshop","releaseId":"${releaseId}","entryId":"${entryId}","version":"1.2.0"}}],"resources":[{"name":"lore-index","resource":"${revision}"}],"search":[{"scope":"lore","kind":"orama","resource":"${revision}"},{"scope":"lore","kind":"documents","resource":"${revision}"}]}}`;
const gitRevision = 'b'.repeat(40);
const builtinLoreV1 = `{"schemaVersion":1,"data":{"id":"wiki:0","kind":"lore","title":"规则","aliases":[],"keywords":["规则"],"summary":"","body":"正文","images":[],"sources":[{"kind":"builtin","version":"v55","gitRevision":"${gitRevision}"}],"category":"其它底层机制","builtin":{"id":0,"category":"其它底层机制","title":"规则","keys":["规则"],"enabled":false,"sourceComment":"规则","rawText":"正文","images":[]}}}`;
const builtinCharacterV1 = `{"schemaVersion":1,"data":{"id":"wiki:241","kind":"character","title":"青衣","aliases":["大兄"],"keywords":[],"summary":"","body":"正文","images":[],"sources":[{"kind":"builtin","version":"v52","gitRevision":"${gitRevision}"}],"facets":{"gender":"女"},"builtin":{"id":241,"name":"青衣","aliases":["大兄"],"enabled":true,"sourceComment":"青衣","affiliation":"","gender":"女","world":"玄天界","realm":"合体","realmTier":"合体期","rawText":"正文","images":[]}}}`;
// A Workshop character an earlier development build stored on Preview, with open facet names.
const openFacetCharacterV1 = `{"schemaVersion":1,"data":{"id":"workshop:${entryId}","kind":"character","title":"林","aliases":[],"keywords":[],"summary":"","body":"正文","images":[],"sources":[{"kind":"workshop","releaseId":"${releaseId}","entryId":"${entryId}","version":"1.2.0"}],"facets":{"境界":"金丹初期","活动区域":"东极青木域"}}}`;
// The same character with the builtin facet names, as canonical JSON: the bytes a publication stores.
const facetCharacterV1 = `{"data":{"aliases":[],"body":"正文","facets":{"affiliation":"散修","gender":"男","realm":"金丹初期","realmTier":"金丹期","world":"玄天界"},"id":"workshop:${entryId}","images":[],"keywords":[],"kind":"character","sources":[{"entryId":"${entryId}","kind":"workshop","releaseId":"${releaseId}","version":"1.2.0"}],"summary":"","title":"林"},"schemaVersion":1}`;
const catalogV1 = `{"schemaVersion":1,"data":{"fingerprint":"${revision}","datasets":[{"datasetId":"builtin:v55","source":"builtin","manifest":"${revision}"}]}}`;
const pointerV1 = `{"schemaVersion":1,"data":{"catalog":"${revision}"}}`;

describe('Wiki Dataset v1 resources', () => {
  it('decodes stored v1 bytes of every resource', () => {
    const document = wikiEntryDocumentCodec.safeDecodeJson(documentV1);
    expect(document.success && document.data.data).toMatchObject({
      id: `workshop:${entryId}`,
      kind: 'lore',
      category: 'places',
    });
    const manifest = wikiDatasetManifestCodec.safeDecodeJson(manifestV1);
    expect(manifest.success && manifest.data.data.entries[0]?.document).toBe(revision);
    expect(manifest.success && manifest.data.data.resources).toEqual([
      { name: 'lore-index', resource: revision },
    ]);
    expect(manifest.success && manifest.data.data.search.map(({ kind }) => kind))
      .toEqual(['orama', 'documents']);
    const catalog = wikiCatalogCodec.safeDecodeJson(catalogV1);
    expect(catalog.success && catalog.data.data.datasets).toEqual([
      { datasetId: 'builtin:v55', source: 'builtin', manifest: revision },
    ]);
    const pointer = wikiCurrentPointerCodec.safeDecodeJson(pointerV1);
    expect(pointer.success && pointer.data.data.catalog).toBe(revision);
  });

  it('decodes builtin documents with their complete generated records', () => {
    const lore = wikiEntryDocumentCodec.safeDecodeJson(builtinLoreV1);
    expect(lore.success && lore.data.data).toMatchObject({
      id: 'wiki:0',
      kind: 'lore',
      builtin: { id: 0, sourceComment: '规则', enabled: false },
    });
    const character = wikiEntryDocumentCodec.safeDecodeJson(builtinCharacterV1);
    expect(character.success && character.data.data).toMatchObject({
      id: 'wiki:241',
      kind: 'character',
      builtin: { id: 241, realmTier: '合体期', world: '玄天界' },
    });
    // The variant decides which record a document may carry.
    const mismatched = JSON.parse(builtinLoreV1) as { data: { builtin: unknown } };
    mismatched.data.builtin = (JSON.parse(builtinCharacterV1) as { data: { builtin: unknown } }).data.builtin;
    expect(wikiEntryDocumentCodec.safeDecode(mismatched).success).toBe(false);
  });

  it('reads a character\'s builtin facet names and drops other names', () => {
    const open = wikiEntryDocumentCodec.safeDecodeJson(openFacetCharacterV1);
    expect(open.success && open.data.data).toMatchObject({ kind: 'character', facets: {} });
    expect(open.success && open.data.data).not.toHaveProperty('extras');

    const decoded = wikiEntryDocumentCodec.decodeJson(facetCharacterV1);
    expect(decoded.data).toMatchObject({
      facets: { gender: '男', world: '玄天界', realm: '金丹初期', realmTier: '金丹期', affiliation: '散修' },
    });
    expect(requireCanonicalJson(wikiEntryDocumentCodec.encode(decoded.data))).toBe(facetCharacterV1);
  });

  it('rejects a future version and repeated manifest identities', () => {
    expect(wikiCurrentPointerCodec.safeDecodeJson(pointerV1.replace('":1', '":2')).success)
      .toBe(false);
    for (const field of ['entries', 'resources', 'search'] as const) {
      const manifest = JSON.parse(manifestV1) as { data: Record<typeof field, unknown[]> };
      manifest.data[field].push(manifest.data[field][0]);
      expect(wikiDatasetManifestCodec.safeDecode(manifest).success).toBe(false);
    }
  });

  it('keeps numeric builtin IDs apart from Workshop entry IDs', () => {
    const builtin = documentV1.replace(`"id":"workshop:${entryId}"`, '"id":"wiki:241"');
    expect(wikiEntryDocumentCodec.safeDecodeJson(builtin).success).toBe(true);
    expect(wikiEntryDocumentCodec.safeDecodeJson(
      documentV1.replace(`"id":"workshop:${entryId}"`, '"id":"241"'),
    ).success).toBe(false);
  });
});

describe('Workshop catalog resources', () => {
  const packages = [{ packageId: 'dlc:daoyuan.pack', title: 'Pack' }];
  const character = { id: `workshop:${entryId}`, packageId: 'dlc:daoyuan.pack', title: '林', summary: '' };
  const loreEntry = { id: character.id, packageId: character.packageId, title: 'Moon Gate', aliases: [], category: 'places' };

  it('decodes the character and Lore indexes', () => {
    const characters = wikiWorkshopCharacterIndexCodec.safeDecode({
      schemaVersion: 1,
      data: { packages, characters: [{ ...character, facets: { gender: '男' }, extras: { 灵根: '木' } }] },
    });
    expect(characters.success && characters.data.data.characters[0]).toMatchObject({ facets: { gender: '男' } });
    const lore = wikiWorkshopLoreIndexCodec.safeDecode({ schemaVersion: 1, data: { packages, lore: [loreEntry] } });
    expect(lore.success && lore.data.data.lore).toEqual([loreEntry]);
  });

  it('rejects repeated packages, repeated entries and an entry of an unlisted package', () => {
    const decodes = (data: unknown) => wikiWorkshopCharacterIndexCodec.safeDecode({ schemaVersion: 1, data }).success;
    expect(decodes({ packages: [...packages, ...packages], characters: [] })).toBe(false);
    expect(decodes({ packages, characters: [character, character] })).toBe(false);
    expect(decodes({ packages, characters: [{ ...character, packageId: 'dlc:daoyuan.other' }] })).toBe(false);
    expect(wikiWorkshopLoreIndexCodec.safeDecode({ schemaVersion: 1, data: { packages: [], lore: [loreEntry] } }).success)
      .toBe(false);
  });

  it('decodes a catalog\'s Workshop references and rejects repeated search references', () => {
    const catalog = JSON.parse(catalogV1) as { data: { datasets: unknown[] } & Record<string, unknown> };
    const artifact = { scope: 'lore', kind: 'orama', resource: revision };
    catalog.data.datasets.push({ datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: revision });
    Object.assign(catalog.data, {
      workshopEntries: revision,
      workshopCharacters: revision,
      workshopLore: revision,
      workshopSearch: { manifest: revision, artifacts: [artifact, { ...artifact, kind: 'documents' }] },
    });
    const decoded = wikiCatalogCodec.safeDecode(catalog);
    expect(decoded.success && decoded.data.data).toMatchObject({
      workshopCharacters: revision,
      workshopLore: revision,
      workshopSearch: { manifest: revision },
    });
    (catalog.data.workshopSearch as { artifacts: unknown[] }).artifacts.push(artifact);
    expect(wikiCatalogCodec.safeDecode(catalog).success).toBe(false);
  });

  it('decodes a catalog whose Workshop Dataset names its stored projection', () => {
    const builtin = (JSON.parse(catalogV1) as { data: { datasets: unknown[] } & Record<string, unknown> }).data;
    const catalog = {
      ...builtin,
      datasets: [
        ...builtin.datasets,
        { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: revision, projection: 'c'.repeat(64) },
      ],
      workshopEntries: revision,
    };

    const decoded = wikiCatalogCodec.decode({ schemaVersion: 1, data: catalog });

    expect(wikiCatalogCodec.decodeJson(wikiCatalogCodec.encodeJson(decoded.data)).data).toEqual(catalog);
  });

  it('requires the Workshop entry index with a Workshop Dataset and forbids every Workshop resource without one', () => {
    const builtin = (JSON.parse(catalogV1) as { data: { datasets: unknown[] } & Record<string, unknown> }).data;
    const decodes = (data: Record<string, unknown>) => wikiCatalogCodec.safeDecode({ schemaVersion: 1, data }).success;
    const workshopDataset = { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: revision };
    const indexes = { workshopEntries: revision, workshopCharacters: revision, workshopLore: revision };
    const search = { manifest: revision, artifacts: [{ scope: 'lore', kind: 'orama', resource: revision }] };
    const workshop = { ...builtin, datasets: [...builtin.datasets, workshopDataset], ...indexes, workshopSearch: search };
    const without = (field: string) => Object.fromEntries(Object.entries(workshop).filter(([key]) => key !== field));

    expect(decodes(workshop)).toBe(true);
    expect(decodes(without('workshopEntries'))).toBe(false);
    expect(decodes(without('workshopCharacters'))).toBe(true);
    expect(decodes(without('workshopLore'))).toBe(true);
    expect(decodes(without('workshopSearch'))).toBe(true);
    expect(decodes({ ...builtin, workshopEntries: revision })).toBe(false);
    expect(decodes({ ...builtin, workshopCharacters: revision })).toBe(false);
    expect(decodes({ ...builtin, workshopLore: revision })).toBe(false);
    expect(decodes({ ...builtin, workshopSearch: search })).toBe(false);
  });

  it('admits the citation index with a Workshop Dataset, with or without it, and forbids it without one', () => {
    const builtin = (JSON.parse(catalogV1) as { data: { datasets: unknown[] } & Record<string, unknown> }).data;
    const decodes = (data: Record<string, unknown>) => wikiCatalogCodec.safeDecode({ schemaVersion: 1, data }).success;
    const workshop = {
      ...builtin,
      datasets: [...builtin.datasets, { datasetId: 'workshop:dlc:daoyuan.pack', source: 'workshop', manifest: revision }],
      workshopEntries: revision,
      workshopCharacters: revision,
      workshopLore: revision,
    };

    expect(decodes(workshop)).toBe(true);
    expect(decodes({ ...workshop, workshopCitations: revision })).toBe(true);
    expect(decodes({ ...builtin, workshopCitations: revision })).toBe(false);
  });
});

describe('Workshop citation index', () => {
  const datasetA = 'workshop:dlc:daoyuan.a';
  const datasetB = 'workshop:dlc:daoyuan.b';
  const uuid = (index: number) => `0198c0de-0000-7000-8000-${String(index).padStart(12, '0')}`;
  const cite = (datasetId: string, index: number) => ({
    kind: 'entry' as const,
    datasetId,
    id: `workshop:${uuid(index)}`,
    entryKind: 'lore' as const,
  });
  const lore = (index: number, version: string, citations: ReturnType<typeof cite>[]): WikiEntryDocument => ({
    id: `workshop:${uuid(index)}`,
    kind: 'lore',
    title: `Entry ${index}`,
    aliases: [],
    keywords: [],
    summary: '',
    body: '',
    images: [],
    sources: [{ kind: 'workshop', releaseId, entryId: uuid(index), version }, ...citations],
    category: 'places',
  });

  it('lists each cited entry once with its selected and edition citers, sorted', () => {
    // A's entry 1 cites B's entry 9 twice and an entry no catalog publishes once.
    const citing = lore(1, '2.0.0', [cite(datasetB, 9), cite(datasetB, 9), cite(datasetA, 99)]);
    const edition = lore(2, '1.0.0', [cite(datasetB, 9)]);
    const index = projectWikiWorkshopCitationIndex([
      { datasetId: datasetB, entries: [lore(9, '1.0.0', [])], editions: [] },
      { datasetId: datasetA, entries: [citing, lore(2, '2.0.0', [])], editions: [edition] },
    ]);

    expect(index).toEqual({
      cited: [
        { datasetId: datasetA, id: `workshop:${uuid(99)}`, citedBy: [
          { datasetId: datasetA, id: `workshop:${uuid(1)}`, kind: 'lore' },
        ] },
        { datasetId: datasetB, id: `workshop:${uuid(9)}`, citedBy: [
          { datasetId: datasetA, id: `workshop:${uuid(1)}`, kind: 'lore' },
          { datasetId: datasetA, id: `workshop:${uuid(2)}`, kind: 'lore', version: '1.0.0' },
        ] },
      ],
    });
    expect(wikiWorkshopCitationIndexCodec.safeDecode({ schemaVersion: 1, data: index }).success).toBe(true);
  });

  it('rejects an unsorted or repeated cited list', () => {
    const decodes = (cited: unknown[]) => wikiWorkshopCitationIndexCodec.safeDecode({
      schemaVersion: 1,
      data: { cited },
    }).success;
    const row = (datasetId: string) => ({ datasetId, id: `workshop:${uuid(9)}`, citedBy: [] });

    expect(decodes([row(datasetA), row(datasetB)])).toBe(true);
    expect(decodes([row(datasetB), row(datasetA)])).toBe(false);
    expect(decodes([row(datasetA), row(datasetA)])).toBe(false);
  });
});

describe('Wiki Dataset keys', () => {
  it('round-trips immutable keys and ignores the pointer and foreign keys', () => {
    expect(parseWikiDatasetKey(wikiDatasetKeys.entry(revision)))
      .toEqual({ kind: 'entry', revision });
    expect(parseWikiDatasetKey(wikiDatasetKeys.search(revision, 'lore')))
      .toEqual({ kind: 'search', revision });
    expect(wikiDatasetKeys.resource(revision)).toBe(`wiki:resource:${revision}`);
    expect(parseWikiDatasetKey(`wiki:resource:${revision}`))
      .toEqual({ kind: 'resource', revision });
    expect(parseWikiDatasetKey(wikiDatasetKeys.current)).toBeNull();
    expect(parseWikiDatasetKey('wiki:entry:short')).toBeNull();
    expect(parseWikiDatasetKey(`other:${revision}`)).toBeNull();
  });
});
