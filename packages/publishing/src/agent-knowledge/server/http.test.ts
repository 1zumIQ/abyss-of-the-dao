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
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/content/versioning';

import type { VersionKey } from '@daoyuan/content/versioning';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import { loadCharacterDataset, loadLoreCatalogIndex } from '@daoyuan/data/server/catalog';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

import {
  type AgentKnowledgeFailureReporter,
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
/** The deployment's failure log: it answers the ID that a 503 carries. */
const reportFailure = vi.fn<AgentKnowledgeFailureReporter>(() => 'recorded-failure');
const deployment = { isEnabled: () => true, reportFailure };

beforeEach(() => { reportFailure.mockClear(); });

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
      { ...deployment, search },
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
    ['', 'query'],
    ['query=', 'query'],
    ['query=%20%20', 'query'],
    ['query=%E5%A2%83%E7%95%8C&scope=fortunes', 'scope'],
    ['query=%E5%A2%83%E7%95%8C&limit=0', 'limit'],
    ['query=%E5%A2%83%E7%95%8C&limit=11', 'limit'],
    ['query=%E5%A2%83%E7%95%8C&limit=01', 'limit'],
    ['query=%E5%A2%83%E7%95%8C&query=%E5%AE%97%E9%97%A8', 'unknown or repeated'],
    ['query=%E5%A2%83%E7%95%8C&url=https%3A%2F%2Fattacker.example', 'unknown or repeated'],
    ['query=%E5%A2%83%E7%95%8C&cursor=unexpected', 'unknown or repeated'],
  ])('rejects invalid parameters without invoking search: %s', async (query, parameter) => {
    const search = vi.fn();
    const response = await getAgentKnowledgeSearchResponse(request(query), {
      ...deployment,
      search,
    });

    expect(response.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
    expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
      .toMatchObject({ data: { error: { code: 'INVALID_REQUEST', message: expect.stringContaining(parameter) } } });
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('fails closed for a disabled deployment and an unpublished version', async () => {
    const search = vi.fn();
    for (const [query, isEnabled] of [
      ['query=%E5%A2%83%E7%95%8C', () => false],
      ['query=%E5%A2%83%E7%95%8C&version=v99', () => true],
    ] as const) {
      const response = await getAgentKnowledgeSearchResponse(request(query), {
        isEnabled,
        reportFailure,
        search,
      });
      expect(response.status).toBe(404);
      expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
        .toMatchObject({ data: { error: { code: 'NOT_AVAILABLE' } } });
    }
    expect(search).not.toHaveBeenCalled();
  });

  it.each([
    ['stale-resource', 'STALE_RESOURCE', 'warning'],
    ['provider-failed', 'PROVIDER_UNAVAILABLE', 'error'],
  ] as const)('distinguishes safe %s failures and names their record', async (reason, code, level) => {
    const response = await getAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        ...deployment,
        search: async () => {
          throw new WikiAgentKnowledgeSearchUnavailableError(reason);
        },
      },
    );

    expect(response.status).toBe(503);
    expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
      .toMatchObject({ data: { error: { code } } });
    expect(response.headers.get('X-DaoYuan-Failure-Id')).toBe('recorded-failure');
    expect(reportFailure).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ reason }), level);
  });

  it('records no failure for a search its client abandoned', async () => {
    const controller = new AbortController();
    await getAgentKnowledgeSearchResponse(
      new Request(request('query=%E5%A2%83%E7%95%8C'), { signal: controller.signal }),
      {
        ...deployment,
        search: async (_input, searched) => {
          controller.abort();
          throw searched?.signal.reason;
        },
      },
    );
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('does not expose unexpected provider details', async () => {
    const response = await getAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        ...deployment,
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
      ...deployment,
      search: knowledge.searchPage,
    });
    expect(firstResponse.status).toBe(200);
    const first = agentKnowledgeSearchPageResponseCodec.decode(await firstResponse.json());
    expect(first.data.total).toBeGreaterThan(10);
    expect(first.data.results).toHaveLength(10);
    const secondResponse = await getAgentKnowledgeSearchPageResponse(
      request(`${query}&cursor=${first.data.nextCursor}`),
      { ...deployment, search: knowledge.searchPage },
    );
    expect(secondResponse.status).toBe(200);
    const second = agentKnowledgeSearchPageResponseCodec.decode(await secondResponse.json());
    expect(second.data.total).toBe(first.data.total);
    expect(second.data.results).not.toEqual(first.data.results);

    const legacyResponse = await getAgentKnowledgeSearchResponse(request(query), {
      ...deployment,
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
      ...deployment,
      search: knowledge.searchPage,
    });
    const page = agentKnowledgeSearchPageResponseCodec.decode(await first.json());
    const continuation = decodeAgentKnowledgeSearchCursor(page.data.nextCursor!);
    const stale = encodeAgentKnowledgeSearchCursor({
      ...continuation, searchRevision: `sha256:${'0'.repeat(64)}`,
    });
    for (const [parameters, status, code] of [
      [`${query}&cursor=invalid`, 400, 'INVALID_REQUEST'],
      [`query=changed&scope=characters&limit=10&cursor=${page.data.nextCursor}`, 400, 'INVALID_REQUEST'],
      [`${query}&cursor=${stale}`, 503, 'STALE_RESOURCE'],
    ] as const) {
      const response = await getAgentKnowledgeSearchPageResponse(request(parameters), {
        ...deployment,
        search: knowledge.searchPage,
      });
      expect(response.status).toBe(status);
      expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
        .toMatchObject({ data: { error: { code } } });
    }
  });
});
