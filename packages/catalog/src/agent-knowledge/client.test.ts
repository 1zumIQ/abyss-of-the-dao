import { describe, expect, it, vi } from 'vitest';

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchResponseCodec,
} from './contracts';
import {
  WikiAgentKnowledgeClientError,
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
} from './client';

const lorePath =
  '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';

describe('Wiki Agent knowledge client', () => {
  it('calls only the fixed search endpoint and decodes the strict result', async () => {
    const fetchMock = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => Response.json(
      agentKnowledgeSearchResponseCodec.encode({
        query: '境界',
        scope: 'lore',
        version: 'v53',
        results: [{
          kind: 'lore',
          title: '境界',
          version: 'v53',
          category: '境界体系',
          keys: ['修为'],
          canonicalPath: lorePath,
        }],
      }),
    ));
    const controller = new AbortController();

    await expect(searchWikiAgentKnowledge({
      query: ' 境界 ',
      scope: 'lore',
      version: 'v53',
      limit: 2,
    }, {
      origin: 'https://wiki.example',
      fetch: fetchMock,
    }, controller.signal)).resolves.toMatchObject({
      schemaVersion: 1,
      data: { results: [{ canonicalPath: lorePath }] },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://wiki.example/api/v1/catalog/agent/search?query=%E5%A2%83%E7%95%8C&scope=lore&version=v53&limit=2',
    );
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
  });

  it('preserves safe server error codes without accepting malformed success bodies', async () => {
    const unavailable = vi.fn(async () => Response.json(
      agentKnowledgeErrorResponseCodec.encode({
        error: {
          code: 'STALE_RESOURCE',
          message: 'Wiki knowledge resources are stale.',
        },
      }),
      { status: 503 },
    ));
    await expect(searchWikiAgentKnowledge({ query: '境界' }, {
      origin: 'https://wiki.example',
      fetch: unavailable,
    })).rejects.toMatchObject({
      code: 'STALE_RESOURCE',
      status: 503,
    });

    await expect(searchWikiAgentKnowledge({ query: '境界' }, {
      origin: 'https://wiki.example',
      fetch: async () => Response.json({ schemaVersion: 1, data: { results: [] } }),
    })).rejects.toBeInstanceOf(WikiAgentKnowledgeClientError);
  });

  it('reads raw Markdown only from same-origin allowlisted final routes', async () => {
    const fetchMock = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => new Response('# 境界', {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    }));
    await expect(readWikiAgentKnowledge({ canonicalPath: lorePath }, {
      origin: 'https://wiki.example',
      fetch: fetchMock,
    })).resolves.toEqual({
      schemaVersion: 1,
      data: { canonicalPath: lorePath, markdown: '# 境界' },
    });
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(lorePath, 'https://wiki.example'),
      expect.objectContaining({ headers: { Accept: 'text/markdown' } }),
    );

    await expect(readWikiAgentKnowledge({ canonicalPath: lorePath }, {
      origin: 'https://wiki.example',
      fetch: async () => new Response('<h1>境界</h1>', {
        headers: { 'Content-Type': 'text/html' },
      }),
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });

    const redirected = new Response('# hostile', {
      headers: { 'Content-Type': 'text/markdown' },
    });
    Object.defineProperty(redirected, 'url', {
      value: 'https://attacker.example/v53/characters/hostile',
    });
    await expect(readWikiAgentKnowledge({ canonicalPath: lorePath }, {
      origin: 'https://wiki.example',
      fetch: async () => redirected,
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });
});
