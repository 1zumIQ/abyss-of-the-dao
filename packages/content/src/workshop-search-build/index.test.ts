import { describe, expect, it } from 'vitest';

import { WORKSHOP_SEARCH_SOURCE, workshopSearchArtifactPolicy } from '@daoyuan/content/workshop-search';
import { hashSearchDocumentSet, SearchArtifactBudgetError } from '@daoyuan/search/build';
import { CATALOG_SEARCH_LIMITS, createCatalogSearchRevisionDescriptor } from '@daoyuan/search/contracts';
import { decodeSearchArtifactResources, getArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';
import { hashSearchResourceBytes } from '@daoyuan/search/resource';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

import {
  buildWorkshopSearch,
  projectWorkshopSearchDocuments,
  WORKSHOP_SEARCH_DOCUMENT_BYTES,
  type WorkshopSearchEntry,
} from './index';

const character = 'workshop:01a04d3f-43fe-73fc-bd69-390b062cee25' as const;
const lore = 'workshop:01a1972a-57bc-7000-8000-000000000001' as const;
const entries: WorkshopSearchEntry[] = [
  {
    id: character, kind: 'character', title: '魏无羡', aliases: ['夷陵老祖'], keywords: ['云梦'],
    summary: '云梦江氏弟子。', facets: { realm: '金丹' }, extras: { 修炼法门: '鬼道' },
  },
  {
    id: lore, kind: 'lore', title: '乱葬岗', aliases: [], keywords: ['夷陵'],
    summary: '怨气聚集之地。', category: '地理',
  },
];
const utf8 = new TextEncoder();

async function build(from: readonly WorkshopSearchEntry[]) {
  return buildWorkshopSearch(await projectWorkshopSearchDocuments(from));
}

describe('projectWorkshopSearchDocuments', () => {
  it('projects each scope\'s documents without entry bodies, under the hash its descriptor carries', async () => {
    const withBody = { ...entries[0]!, body: '擅长吹笛。' } as WorkshopSearchEntry;
    const projected = await projectWorkshopSearchDocuments([withBody, entries[1]!]);
    expect(projected.scopes.map(({ scope, documents }) => [scope, documents.map(({ key }) => key)])).toEqual([
      ['characters', [`character:${character}`]],
      ['lore', [`lore:${lore}`]],
    ]);
    expect(JSON.stringify(projected)).not.toContain('吹笛');
    expect(projected).toEqual(await projectWorkshopSearchDocuments(entries));
    const built = await buildWorkshopSearch(projected);
    const manifest = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(built.manifest));
    if (!manifest.success) throw manifest.error;
    for (const { scope, documents, documentSetHash } of projected.scopes) {
      expect(documentSetHash).toBe(await hashSearchDocumentSet(documents));
      expect(manifest.data.data.scopes[scope]?.documentSetHash).toBe(documentSetHash);
    }
  });

  it('changes a scope\'s hash when a summary changes, and only that scope\'s', async () => {
    const [before, after] = await Promise.all([
      projectWorkshopSearchDocuments(entries),
      projectWorkshopSearchDocuments([entries[0]!, { ...entries[1]!, summary: '改写。' }]),
    ]);
    expect(after.scopes[0]?.documentSetHash).toBe(before.scopes[0]?.documentSetHash);
    expect(after.scopes[1]?.documentSetHash).not.toBe(before.scopes[1]?.documentSetHash);
  });

  it('refuses a scope whose documents would outgrow an index', async () => {
    const large = { ...entries[1]!, summary: '道'.repeat(WORKSHOP_SEARCH_DOCUMENT_BYTES / 3) };
    await expect(projectWorkshopSearchDocuments([entries[0]!, large]))
      .rejects.toBeInstanceOf(SearchArtifactBudgetError);
  });

  it('refuses entries beyond the format limits', async () => {
    const many = Array.from({ length: CATALOG_SEARCH_LIMITS.documentsPerScope + 1 }, (_, index) => ({
      ...entries[1]!,
      id: `workshop:01a1972a-57bc-7000-8000-${index.toString(16).padStart(12, '0')}` as const,
    }));
    await expect(projectWorkshopSearchDocuments(many)).rejects.toBeInstanceOf(SearchArtifactBudgetError);
  });
});

describe('buildWorkshopSearch', () => {
  it('builds both scopes in the builtin formats under a verified revision', async () => {
    const built = await build(entries);
    const manifest = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(built.manifest));
    if (!manifest.success) throw manifest.error;
    expect(manifest.data.data.sourceVersion).toBe(WORKSHOP_SEARCH_SOURCE);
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
    const [first, second] = await Promise.all([build(entries), build([...entries].reverse())]);
    expect(second).toEqual(first);
  });

  it('answers text, alias, facet, extra and pinyin queries through the shared provider', async () => {
    const built = await build(entries);
    const provider = (scope: 'characters' | 'lore', key: string) => {
      const identity = { sourceVersion: WORKSHOP_SEARCH_SOURCE, scope };
      return getArtifactSearchProvider({
        cacheNamespace: 'server',
        identity,
        revision: built.searchRevision,
        expectedKeys: [key],
        policy: workshopSearchArtifactPolicy,
        resources: decodeSearchArtifactResources(identity, workshopSearchArtifactPolicy, async (kind) => (
          utf8.encode(kind === 'manifest' ? built.manifest : built.artifacts.find((artifact) => (
            artifact.scope === scope && artifact.kind === (kind === 'legacy' ? 'documents' : 'orama')
          ))!.bytes)
        )),
      });
    };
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
    expect(await keys('characters', characterKey, '江氏')).toEqual([characterKey]);
    expect(await keys('lore', loreKey, '地理')).toEqual([loreKey]);
    expect(await keys('lore', loreKey, '怨气')).toEqual([loreKey]);
    expect(await keys('lore', loreKey, '江氏')).toEqual([]);
  });

  it('builds an empty scope', async () => {
    const built = await build(entries.slice(0, 1));
    const manifest = workshopSearchArtifactPolicy.manifest.safeDecode(JSON.parse(built.manifest));
    expect(manifest.success && manifest.data.data.scopes.lore?.documentCount).toBe(0);
  });
});
