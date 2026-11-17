// @vitest-environment node

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
  type AgentKnowledgeSearchInput,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  decodeAgentKnowledgeSearchCursor,
  encodeAgentKnowledgeSearchCursor,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';

import type { VersionKey } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/server';
import { loadCharacterDataset, loadLoreCatalogIndex } from '@daoyuan/data/server/catalog';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

import {
  getAgentKnowledgeSearchResponse,
  getAgentKnowledgeSearchPageResponse,
} from './http';
import { createAgentKnowledgeSearch, WikiAgentKnowledgeSearchUnavailableError } from './search';

const knowledge = createAgentKnowledgeSearch({
  catalog: {
    getVersionDataset: (version: VersionKey) => loadCharacterDataset(generatedCatalogSource, version),
    getLoreIndexData: (version: VersionKey) => loadLoreCatalogIndex(generatedCatalogSource, version),
  },
  searchAssets: generatedCatalogSearchAssets,
});
const enabled = () => true;

function request(query: string): Request {
  return new Request(`https://wiki.example/api/v1/catalog/agent/search?${query}`);
}

describe('Wiki Agent knowledge search HTTP owner', () => {
  it('normalizes defaults and returns the strict no-store v1 response', async () => {
    const search = vi.fn(async (input: AgentKnowledgeSearchInput) => (
      agentKnowledgeSearchResponseCodec.encode({
      query: input.query,
      scope: input.scope,
      version: input.version,
      results: [],
      })
    ));
    const response = await getAgentKnowledgeSearchResponse(
      request('query=%20e%CC%81%E5%A2%83%20'),
      { isEnabled: enabled, search },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('CDN-Cache-Control')).toBe('no-store');
    expect(search).toHaveBeenCalledWith({
      query: 'é境',
      scope: 'all',
      version: DEFAULT_VERSION_KEY,
      limit: 5,
    }, expect.any(Request));
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        query: 'é境',
        scope: 'all',
        version: DEFAULT_VERSION_KEY,
        results: [],
      },
    });
  });

  it.each([
    '',
    'query=',
    'query=%20%20',
    'query=%E5%A2%83%E7%95%8C&scope=fortunes',
    'query=%E5%A2%83%E7%95%8C&limit=0',
    'query=%E5%A2%83%E7%95%8C&limit=11',
    'query=%E5%A2%83%E7%95%8C&limit=01',
    'query=%E5%A2%83%E7%95%8C&query=%E5%AE%97%E9%97%A8',
    'query=%E5%A2%83%E7%95%8C&url=https%3A%2F%2Fattacker.example',
    'query=%E5%A2%83%E7%95%8C&cursor=unexpected',
  ])('rejects invalid parameters without invoking search: %s', async (query) => {
    const search = vi.fn();
    const response = await getAgentKnowledgeSearchResponse(request(query), {
      isEnabled: enabled,
      search,
    });

    expect(response.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
    expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
      .toMatchObject({ data: { error: { code: 'INVALID_REQUEST' } } });
  });

  it('fails closed for disabled, invalid, and unpublished configurations', async () => {
    const search = vi.fn();
    for (const [query, isEnabled] of [
      ['query=%E5%A2%83%E7%95%8C', () => false],
      ['query=%E5%A2%83%E7%95%8C', () => { throw new Error('Invalid agent-friendly configuration'); }],
      ['query=%E5%A2%83%E7%95%8C&version=v99', enabled],
    ] as const) {
      const response = await getAgentKnowledgeSearchResponse(request(query), {
        isEnabled,
        search,
      });
      expect(response.status).toBe(404);
      expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
        .toMatchObject({ data: { error: { code: 'NOT_AVAILABLE' } } });
    }
    expect(search).not.toHaveBeenCalled();
  });

  it.each([
    ['stale-resource', 'STALE_RESOURCE'],
    ['provider-failed', 'PROVIDER_UNAVAILABLE'],
  ] as const)('distinguishes safe %s failures', async (reason, code) => {
    const response = await getAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        isEnabled: enabled,
        search: async () => {
          throw new WikiAgentKnowledgeSearchUnavailableError(reason);
        },
      },
    );

    expect(response.status).toBe(503);
    expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
      .toMatchObject({ data: { error: { code } } });
  });

  it('does not expose unexpected provider details', async () => {
    const response = await getAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        isEnabled: enabled,
        search: async () => {
          throw new Error('secret provider pathname and stack');
        },
      },
    );
    const body = await response.text();

    expect(response.status).toBe(503);
    expect(body).toContain('PROVIDER_UNAVAILABLE');
    expect(body).not.toContain('secret provider pathname');
    expect(body).not.toContain('stack');
  });

  it('returns bounded V2 pages through HTTP and preserves the V1 wire response', async () => {
    const query = 'query=%E5%AE%97%E9%97%A8&scope=characters&limit=10';
    const firstResponse = await getAgentKnowledgeSearchPageResponse(request(query), {
      isEnabled: enabled,
      search: knowledge.searchPage,
    });
    expect(firstResponse.status).toBe(200);
    expect(firstResponse.headers.get('Cache-Control')).toBe('no-store');
    expect(firstResponse.headers.get('CDN-Cache-Control')).toBe('no-store');
    const first = agentKnowledgeSearchPageResponseCodec.decode(await firstResponse.json());
    expect(first.data.total).toBeGreaterThan(10);
    expect(first.data.results).toHaveLength(10);
    expect(first.data.nextCursor).toBeTypeOf('string');
    const secondResponse = await getAgentKnowledgeSearchPageResponse(
      request(`${query}&cursor=${first.data.nextCursor}`),
      { isEnabled: enabled, search: knowledge.searchPage },
    );
    expect(secondResponse.status).toBe(200);
    const second = agentKnowledgeSearchPageResponseCodec.decode(await secondResponse.json());
    expect(second.data.total).toBe(first.data.total);
    expect(second.data.results).not.toEqual(first.data.results);

    const legacyResponse = await getAgentKnowledgeSearchResponse(request(query), {
      isEnabled: enabled,
      search: knowledge.search,
    });
    expect(agentKnowledgeSearchResponseCodec.decode(await legacyResponse.json())).toEqual({
      schemaVersion: 1,
      data: {
        query: first.data.query, scope: first.data.scope, version: first.data.version,
        results: first.data.results,
      },
    });
  });

  it('distinguishes invalid continuations and changed resources from exhaustion over HTTP', async () => {
    const query = 'query=%E5%AE%97%E9%97%A8&scope=characters&limit=10';
    const first = await getAgentKnowledgeSearchPageResponse(request(query), {
      isEnabled: enabled,
      search: knowledge.searchPage,
    });
    const page = agentKnowledgeSearchPageResponseCodec.decode(await first.json());
    const continuation = decodeAgentKnowledgeSearchCursor(page.data.nextCursor!);
    const stale = encodeAgentKnowledgeSearchCursor({
      ...continuation, searchRevision: `sha256:${'0'.repeat(64)}`,
    });
    for (const [parameters, status, code] of [
      [`${query}&cursor=invalid`, 400, 'INVALID_REQUEST'],
      [`${query}&cursor=one&cursor=two`, 400, 'INVALID_REQUEST'],
      [`query=changed&scope=characters&limit=10&cursor=${page.data.nextCursor}`, 400, 'INVALID_REQUEST'],
      [`${query}&cursor=${stale}`, 503, 'STALE_RESOURCE'],
    ] as const) {
      const response = await getAgentKnowledgeSearchPageResponse(request(parameters), {
        isEnabled: enabled,
        search: knowledge.searchPage,
      });
      expect(response.status).toBe(status);
      expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
        .toMatchObject({ data: { error: { code } } });
    }
    const unavailable = await getAgentKnowledgeSearchPageResponse(request(query), {
      isEnabled: enabled,
      search: async () => { throw new Error('provider details'); },
    });
    expect(unavailable.status).toBe(503);
    expect(agentKnowledgeErrorResponseCodec.decode(await unavailable.json()))
      .toMatchObject({ data: { error: { code: 'PROVIDER_UNAVAILABLE' } } });
  });
});
