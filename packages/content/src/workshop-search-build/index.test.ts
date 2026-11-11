import { describe, expect, it } from 'vitest';

import { workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { SearchArtifactBudgetError } from '@daoyuan/search/build';
import { CATALOG_SEARCH_LIMITS, createCatalogSearchRevisionDescriptor } from '@daoyuan/search/contracts';
import { getArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';
import { hashSearchResourceBytes } from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import { buildWorkshopDatasetSearch, WORKSHOP_SEARCH_DOCUMENT_BYTES, type WorkshopSearchEntry } from './index';

const datasetId = 'workshop:mod:pub_v1_0c5522ff738afa3499f16d8a1daafe79.template';
const character = 'workshop:01a04d3f-43fe-73fc-bd69-390b062cee25' as const;
const lore = 'workshop:01a1972a-57bc-7000-8000-000000000001' as const;
const entries: WorkshopSearchEntry[] = [
  {
    id: character, kind: 'character', title: '魏无羡', aliases: ['夷陵老祖'], keywords: ['云梦'],
    summary: '云梦江氏弟子。', body: '擅长吹笛。', facets: { realm: '金丹' }, extras: { 修炼法门: '鬼道' },
  },
  {
    id: lore, kind: 'lore', title: '乱葬岗', aliases: [], keywords: ['夷陵'],
    summary: '', body: '怨气聚集之地。', category: '地理',
  },
];
const utf8 = new TextEncoder();

describe('buildWorkshopDatasetSearch', () => {
  it('builds both scopes in the builtin formats under a verified revision', async () => {
    const built = await buildWorkshopDatasetSearch(datasetId, entries);
    const manifest = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(built.manifest));
    if (!manifest.success) throw manifest.error;
    expect(manifest.data.data.sourceVersion).toBe(datasetId);
    expect(Object.keys(manifest.data.data.scopes)).toEqual(['characters', 'lore']);
    expect(await hashSearchResourceBytes(utf8.encode(canonicalizeJson(
      createCatalogSearchRevisionDescriptor(manifest.data),
    )))).toBe(built.searchRevision);
    expect(built.artifacts.map(({ scope, kind }) => `${scope}:${kind}`)).toEqual([
      'characters:documents', 'characters:orama', 'lore:documents', 'lore:orama',
    ]);
    for (const artifact of built.artifacts) {
      expect(await hashSearchResourceBytes(utf8.encode(artifact.bytes))).toBe(`sha256:${artifact.revision}`);
    }
  });

  it('is a function of its entries alone', async () => {
    const [first, second] = await Promise.all([
      buildWorkshopDatasetSearch(datasetId, entries),
      buildWorkshopDatasetSearch(datasetId, [...entries].reverse()),
    ]);
    expect(second).toEqual(first);
  });

  it('answers text, alias, facet, extra and pinyin queries through the shared provider', async () => {
    const built = await buildWorkshopDatasetSearch(datasetId, entries);
    const provider = (scope: 'characters' | 'lore', key: string) => getArtifactSearchProvider({
      cacheNamespace: 'server',
      identity: { sourceVersion: datasetId, scope },
      revision: built.searchRevision,
      expectedKeys: [key],
      policy: workshopSearchArtifactPolicy,
      readResource: async (target) => utf8.encode(target.kind === 'manifest'
        ? built.manifest
        : built.artifacts.find((artifact) => (
          artifact.scope === target.scope && artifact.kind === (target.artifact === 'legacy' ? 'documents' : 'orama')
        ))!.bytes),
    });
    const keys = async (scope: 'characters' | 'lore', key: string, query: string) => {
      const outcome = await provider(scope, key).search(query, new AbortController().signal);
      if (outcome.status !== 'success') throw new Error(`Search failed: ${outcome.reason}`);
      return outcome.hits.map((hit) => hit.key);
    };
    const characterKey = `character:${character}`;
    const loreKey = `lore:${lore}`;
    expect(await keys('characters', characterKey, '夷陵老祖')).toEqual([characterKey]);
    expect(await keys('characters', characterKey, '金丹')).toEqual([characterKey]);
    expect(await keys('characters', characterKey, '鬼道')).toEqual([characterKey]);
    expect(await keys('characters', characterKey, 'weiwuxian')).toEqual([characterKey]);
    expect(await keys('characters', characterKey, '吹笛')).toEqual([characterKey]);
    expect(await keys('lore', loreKey, '地理')).toEqual([loreKey]);
    expect(await keys('lore', loreKey, '江氏')).toEqual([]);
  });

  it('builds an empty scope', async () => {
    const built = await buildWorkshopDatasetSearch(datasetId, entries.slice(0, 1));
    const manifest = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(built.manifest));
    expect(manifest.success && manifest.data.data.scopes.lore?.documentCount).toBe(0);
  });

  it('refuses a scope whose documents would outgrow an index before building one', async () => {
    const large = { ...entries[1]!, body: '道'.repeat(WORKSHOP_SEARCH_DOCUMENT_BYTES / 3) };
    await expect(buildWorkshopDatasetSearch(datasetId, [entries[0]!, large]))
      .rejects.toBeInstanceOf(SearchArtifactBudgetError);
  });

  it('refuses entries beyond the format limits', async () => {
    const many = Array.from({ length: CATALOG_SEARCH_LIMITS.documentsPerScope + 1 }, (_, index) => ({
      ...entries[1]!,
      id: `workshop:01a1972a-57bc-7000-8000-${index.toString(16).padStart(12, '0')}` as const,
    }));
    await expect(buildWorkshopDatasetSearch(datasetId, many)).rejects.toBeInstanceOf(SearchArtifactBudgetError);
  });
});
