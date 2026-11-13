// @vitest-environment node

import {
  agentKnowledgeSearchInputSchema,
  agentKnowledgeSearchPageInputSchema,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  decodeAgentKnowledgeSearchCursor,
  encodeAgentKnowledgeSearchCursor,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { VersionKey } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/server';
import { loadCharacterDataset, loadLoreCatalogIndex } from '@daoyuan/data/server/catalog';
import { getServerCatalogSearchProvider } from '@daoyuan/data/search';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';
import { resetArtifactSearchProvider } from '@daoyuan/search/artifacts-provider';

import { createAgentKnowledgeSearch } from './search';

const catalog = {
  getVersionDataset: (version: VersionKey) => loadCharacterDataset(generatedCatalogSource, version),
  getLoreIndexData: (version: VersionKey) => loadLoreCatalogIndex(generatedCatalogSource, version),
};
const searchAssets = generatedCatalogSearchAssets;
const knowledge = createAgentKnowledgeSearch({ catalog, searchAssets });

describe('Wiki Agent Catalog knowledge search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('searches real character resources without public HTTP or Applause projection', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('Agent search must not self-fetch Wiki resources');
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await knowledge.search(
      agentKnowledgeSearchInputSchema.parse({
        query: '林若悠',
        scope: 'characters',
        version: 'v53',
        limit: 5,
      }),
    );

    expect(response).toMatchObject({
      schemaVersion: 1,
      data: {
        query: '林若悠',
        scope: 'characters',
        version: 'v53',
      },
    });
    expect(response.data.results).toContainEqual(expect.objectContaining({
      kind: 'character',
      title: '林若悠',
      canonicalPath: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    }));
    const serialized = JSON.stringify(response);
    for (const privateField of [
      'character:2',
      'matchTier',
      'score',
      'provider',
      'revision',
      'generatedAt',
      'rawText',
      'searchText',
    ]) {
      expect(serialized).not.toContain(privateField);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches again after a failed resource load', async () => {
    const revision = await generatedCatalogSearchAssets.loadSearchRevision('v53');
    const identity = { sourceVersion: 'v53', scope: 'characters' } as const;
    resetArtifactSearchProvider('server', identity, revision);
    // Fails twice because the primary and the fallback each read the manifest once in a request.
    let manifestFailures = 2;
    const flaky = {
      ...generatedCatalogSearchAssets,
      loadManifest: async (...args: Parameters<typeof generatedCatalogSearchAssets.loadManifest>) => {
        if (manifestFailures > 0) {
          manifestFailures -= 1;
          throw new Error('transient manifest read failure');
        }
        return generatedCatalogSearchAssets.loadManifest(...args);
      },
    };
    const flakyKnowledge = createAgentKnowledgeSearch({ catalog, searchAssets: flaky });
    const input = agentKnowledgeSearchInputSchema.parse({
      query: '林若悠',
      scope: 'characters',
      version: 'v53',
      limit: 5,
    });

    try {
      await expect(flakyKnowledge.search(input))
        .rejects.toMatchObject({ name: 'WikiAgentKnowledgeSearchUnavailableError' });
      expect(manifestFailures).toBe(0);
      const response = await flakyKnowledge.search(input);
      expect(response.data.results).toContainEqual(expect.objectContaining({
        kind: 'character',
        title: '林若悠',
      }));
    } finally {
      resetArtifactSearchProvider('server', identity, revision);
    }
  });

  it('searches the real lore index and emits canonical public paths', async () => {
    const response = await knowledge.search(
      agentKnowledgeSearchInputSchema.parse({
        query: '境界',
        scope: 'lore',
        version: 'v53',
        limit: 3,
      }),
    );

    expect(response.data.results).toContainEqual(expect.objectContaining({
      kind: 'lore',
      title: "境界",
      version: 'v53',
      category: '境界体系',
      canonicalPath:
        '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    }));
    expect(response.data.results.length).toBeGreaterThan(0);
    expect(response.data.results.length).toBeLessThanOrEqual(3);
  });

  it('combines character and lore hits through the shared ranker before limiting', async () => {
    const response = await knowledge.search(
      agentKnowledgeSearchInputSchema.parse({
        query: '玉灵宫',
        scope: 'all',
        version: 'v53',
        limit: 1,
      }),
    );

    expect(response.data.scope).toBe('all');
    expect(response.data.results).toHaveLength(1);
    expect(response.data.results[0]?.canonicalPath).toMatch(
      /^\/v53\/(?:characters|lore)\//u,
    );
  });

  it('traverses every real match once across bounded pages with a repeatable final page', async () => {
    const input = agentKnowledgeSearchPageInputSchema.parse({
      query: '宗门', scope: 'characters', limit: 10,
    });
    const dataset = await catalog.getVersionDataset(input.version);
    const provider = await getServerCatalogSearchProvider(searchAssets, {
      sourceVersion: input.version,
      scope: 'characters',
    }, dataset.characters.map(({ id }) => `character:${id}`));
    const expected = await provider.search(input.query, new AbortController().signal);
    expect(expected.status).toBe('success');
    if (expected.status !== 'success') throw new Error('Fixture search unavailable');
    expect(expected.hits.length).toBeGreaterThan(10);
    const expectedKeys = new Set(expected.hits.map(({ key }) => key));
    const expectedTitles = dataset.characters
      .filter(({ id }) => expectedKeys.has(`character:${id}`))
      .map(({ name }) => name);
    const paths: string[] = [];
    const titles: string[] = [];
    let cursor: string | undefined;
    let lastInput = input;
    let response;
    do {
      lastInput = { ...input, ...(cursor ? { cursor } : {}) };
      response = await knowledge.searchPage(lastInput);
      expect(response.schemaVersion).toBe(2);
      expect(response.data.total).toBe(expectedKeys.size);
      expect(response.data.results.length).toBeGreaterThan(0);
      expect(response.data.results.length).toBeLessThanOrEqual(input.limit);
      paths.push(...response.data.results.map(({ canonicalPath }) => canonicalPath));
      titles.push(...response.data.results.map(({ title }) => title));
      cursor = response.data.nextCursor ?? undefined;
      expect(paths.length).toBeLessThanOrEqual(expectedKeys.size);
    } while (cursor);
    expect(new Set(paths).size).toBe(expectedKeys.size);
    expect([...titles].sort()).toEqual([...expectedTitles].sort());
    await expect(knowledge.searchPage(lastInput)).resolves.toEqual(response);

    const legacy = await knowledge.search(input);
    const firstPage = await knowledge.searchPage(input);
    expect(legacy.data.results).toEqual(firstPage.data.results);
  });

  it('returns a complete empty page only for a successful search without matches', async () => {
    await expect(knowledge.searchPage(
      agentKnowledgeSearchPageInputSchema.parse({ query: 'no-such-knowledge-98a712' }),
    )).resolves.toMatchObject({
      schemaVersion: 2,
      data: { results: [], total: 0, nextCursor: null },
    });
  });

  it('rejects malformed, query-mismatched, and out-of-range continuations', async () => {
    const input = agentKnowledgeSearchPageInputSchema.parse({
      query: '青木域', scope: 'characters', limit: 2,
    });
    const first = await knowledge.searchPage(input);
    const cursor = first.data.nextCursor!;
    for (const continuation of [
      { ...input, cursor: 'bad-cursor' },
      { ...input, query: '玉灵宫', cursor },
      { ...input, scope: 'all' as const, cursor },
      { ...input, version: 'v52' as const, cursor },
      { ...input, limit: 3, cursor },
      { ...input, cursor: encodeAgentKnowledgeSearchCursor({
        ...decodeAgentKnowledgeSearchCursor(cursor),
        offset: (first.data.total + 1) * input.limit,
      }) },
    ]) {
      await expect(knowledge.searchPage(continuation))
        .rejects.toMatchObject({ name: 'WikiAgentKnowledgeSearchInvalidCursorError' });
    }
  });

  it('rejects continuation when dataset or search provider identity changes', async () => {
    const input = agentKnowledgeSearchPageInputSchema.parse({
      query: '青木域', scope: 'characters', limit: 2,
    });
    const first = await knowledge.searchPage(input);
    const continuation = decodeAgentKnowledgeSearchCursor(first.data.nextCursor!);
    const resource = continuation.resources[0]!;
    for (const changed of [
      { ...continuation, searchRevision: `sha256:${'0'.repeat(64)}` },
      { ...continuation, resources: [{ ...resource, generatedAt: '2000-01-01T00:00:00.000Z' }] },
      { ...continuation, resources: [{ ...resource, provider: resource.provider === 'orama'
        ? 'substring' as const : 'orama' as const }] },
    ]) {
      await expect(knowledge.searchPage({
        ...input, cursor: encodeAgentKnowledgeSearchCursor(changed),
      })).rejects.toMatchObject({ reason: 'stale-resource' });
    }
  });
});
