// @vitest-environment node

import {
  agentKnowledgeSearchInputSchema,
} from '@daoyuan/catalog/agent-knowledge';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { searchWikiAgentCatalogKnowledge } from './search';

describe('Wiki Agent Catalog knowledge search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('searches real character resources without public HTTP or Applause projection', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('Agent search must not self-fetch Wiki resources');
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await searchWikiAgentCatalogKnowledge(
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

  it('searches the real lore index and emits canonical public paths', async () => {
    const response = await searchWikiAgentCatalogKnowledge(
      agentKnowledgeSearchInputSchema.parse({
        query: '境界',
        scope: 'lore',
        version: 'v53',
        limit: 3,
      }),
    );

    expect(response.data.results).toContainEqual(expect.objectContaining({
      kind: 'lore',
      title: '境界',
      version: 'v53',
      category: '境界体系',
      canonicalPath:
        '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    }));
    expect(response.data.results.length).toBeGreaterThan(0);
    expect(response.data.results.length).toBeLessThanOrEqual(3);
  });

  it('combines character and lore hits through the shared ranker before limiting', async () => {
    const response = await searchWikiAgentCatalogKnowledge(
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
});
