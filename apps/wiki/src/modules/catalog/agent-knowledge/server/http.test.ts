// @vitest-environment node

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchResponseCodec,
  type AgentKnowledgeSearchInput,
} from '@daoyuan/catalog/agent-knowledge';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';

import { getWikiAgentKnowledgeSearchResponse } from './http';
import { WikiAgentKnowledgeSearchUnavailableError } from './search';

const enabledEnvironment = {
  DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
} as const;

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
    const response = await getWikiAgentKnowledgeSearchResponse(
      request('query=%20e%CC%81%E5%A2%83%20'),
      { environment: enabledEnvironment, search },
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
  ])('rejects invalid parameters without invoking search: %s', async (query) => {
    const search = vi.fn();
    const response = await getWikiAgentKnowledgeSearchResponse(request(query), {
      environment: enabledEnvironment,
      search,
    });

    expect(response.status).toBe(400);
    expect(search).not.toHaveBeenCalled();
    expect(agentKnowledgeErrorResponseCodec.decode(await response.json()))
      .toMatchObject({ data: { error: { code: 'INVALID_REQUEST' } } });
  });

  it('fails closed for disabled, invalid, and unpublished configurations', async () => {
    const search = vi.fn();
    for (const [query, environment] of [
      ['query=%E5%A2%83%E7%95%8C', { DAOYUAN_ENABLE_AGENT_FRIENDLY: 'false' }],
      ['query=%E5%A2%83%E7%95%8C', { DAOYUAN_ENABLE_AGENT_FRIENDLY: 'invalid' }],
      ['query=%E5%A2%83%E7%95%8C&version=v99', enabledEnvironment],
    ] as const) {
      const response = await getWikiAgentKnowledgeSearchResponse(request(query), {
        environment,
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
    const response = await getWikiAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        environment: enabledEnvironment,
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
    const response = await getWikiAgentKnowledgeSearchResponse(
      request('query=%E5%A2%83%E7%95%8C'),
      {
        environment: enabledEnvironment,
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
});
