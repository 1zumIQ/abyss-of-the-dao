import { describe, expect, it } from 'vitest';

import {
  parseWikiDatasetKey,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
} from '@daoyuan/content/wiki-dataset';

const revision = 'a'.repeat(64);
const entryId = '0198c0de-0000-7000-8000-000000000001';
const releaseId = '0198c0de-0000-7000-8000-000000000002';

// Literal v1 bytes: these lineages are stored in KV and PostgreSQL.
const documentV1 = `{"schemaVersion":1,"data":{"id":"workshop:${entryId}","kind":"lore","title":"Moon Gate","aliases":["Gate"],"keywords":[],"summary":"A gate.","body":"# Moon Gate","images":[],"sources":[{"kind":"workshop","releaseId":"${releaseId}","entryId":"${entryId}"}],"category":"places"}}`;
const manifestV1 = `{"schemaVersion":1,"data":{"datasetId":"workshop:mod:author.pack","presentation":{"kind":"workshop","packageId":"mod:author.pack","title":"Pack"},"entries":[{"id":"workshop:${entryId}","kind":"lore","title":"Moon Gate","aliases":[],"category":"places","document":"${revision}","source":{"kind":"workshop","releaseId":"${releaseId}","entryId":"${entryId}"}}],"search":[{"scope":"lore","resource":"${revision}"}]}}`;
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
    const catalog = wikiCatalogCodec.safeDecodeJson(catalogV1);
    expect(catalog.success && catalog.data.data.datasets).toEqual([
      { datasetId: 'builtin:v55', source: 'builtin', manifest: revision },
    ]);
    const pointer = wikiCurrentPointerCodec.safeDecodeJson(pointerV1);
    expect(pointer.success && pointer.data.data.catalog).toBe(revision);
  });

  it('rejects a future version and a repeated entry ID', () => {
    expect(wikiCurrentPointerCodec.safeDecodeJson(pointerV1.replace('":1', '":2')).success)
      .toBe(false);
    const manifest = JSON.parse(manifestV1) as { data: { entries: unknown[] } };
    manifest.data.entries.push(manifest.data.entries[0]);
    expect(wikiDatasetManifestCodec.safeDecode(manifest).success).toBe(false);
  });

  it('keeps numeric builtin IDs apart from Workshop entry IDs', () => {
    const builtin = documentV1.replace(`"id":"workshop:${entryId}"`, '"id":"wiki:241"');
    expect(wikiEntryDocumentCodec.safeDecodeJson(builtin).success).toBe(true);
    expect(wikiEntryDocumentCodec.safeDecodeJson(
      documentV1.replace(`"id":"workshop:${entryId}"`, '"id":"241"'),
    ).success).toBe(false);
  });
});

describe('Wiki Dataset keys', () => {
  it('round-trips immutable keys and ignores the pointer and foreign keys', () => {
    expect(parseWikiDatasetKey(wikiDatasetKeys.entry(revision)))
      .toEqual({ kind: 'entry', revision });
    expect(parseWikiDatasetKey(wikiDatasetKeys.search(revision, 'lore')))
      .toEqual({ kind: 'search', revision });
    expect(parseWikiDatasetKey(wikiDatasetKeys.current)).toBeNull();
    expect(parseWikiDatasetKey('wiki:entry:short')).toBeNull();
    expect(parseWikiDatasetKey(`other:${revision}`)).toBeNull();
  });
});
