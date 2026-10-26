import { describe, expect, it, vi } from 'vitest';

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
} from './contracts';
import { encodeAgentKnowledgeSearchCursor } from '@daoyuan/publishing/agent-knowledge/contracts';
import {
  WikiAgentKnowledgeClientError,
  readWikiAgentKnowledge,
  searchWikiAgentKnowledge,
} from './client';

const lorePath =
  '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';

describe('Wiki Agent knowledge client', () => {
  it('calls only the paginated endpoint and decodes its canonical result', async () => {
    const fetchMock = vi.fn(async (
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ) => Response.json(
      agentKnowledgeSearchPageResponseCodec.encode({
        query: '境界',
        scope: 'lore',
        version: 'v53',
        total: 1,
        nextCursor: null,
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
      schemaVersion: 2,
      data: { results: [{ canonicalPath: lorePath }], total: 1, nextCursor: null },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toBe(
      'https://wiki.example/api/v2/catalog/agent/search?query=%E5%A2%83%E7%95%8C&scope=lore&version=v53&limit=2',
    );
    expect(init).toMatchObject({
      method: 'GET',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
  });

  it('passes opaque continuation and validates the final page against its request', async () => {
    const input = { query: '境界', scope: 'lore' as const, version: 'v53' as const, limit: 1 };
    const cursor = encodeAgentKnowledgeSearchCursor({
      ...input,
      offset: 1,
      searchRevision: `sha256:${'1'.repeat(64)}`,
      resources: [{ scope: 'lore', generatedAt: '2026-09-01T00:00:00Z', provider: 'orama' }],
    });
    const data = {
      ...input,
      total: 2,
      nextCursor: null,
      results: [{
        kind: 'lore' as const, title: '境界', version: 'v53' as const,
        category: '境界体系' as const, keys: ['修为'], canonicalPath: lorePath,
      }],
    };
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) => (
      Response.json(agentKnowledgeSearchPageResponseCodec.encode(data))
    ));
    await expect(searchWikiAgentKnowledge({ ...input, cursor }, {
      origin: 'https://wiki.example', fetch: fetchMock,
    })).resolves.toMatchObject({ data: { total: 2, nextCursor: null } });
    expect(new URL(String(fetchMock.mock.calls[0]?.[0])).searchParams.get('cursor'))
      .toBe(cursor);
    await expect(searchWikiAgentKnowledge({ ...input, query: '宗门', cursor }, {
      origin: 'https://wiki.example', fetch: fetchMock,
    })).rejects.toMatchObject({ code: 'INVALID_REQUEST' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    for (const invalid of [
      { ...data, query: '宗门' },
      { ...data, scope: 'all' },
      { ...data, version: 'v52' },
      { ...data, total: 1 },
      { ...data, total: 3 },
      { ...data, results: [] },
      { ...data, nextCursor: cursor },
      { ...data, results: [{ ...data.results[0], title: '不一致的名称' }] },
      { ...data, results: [{ ...data.results[0], category: '世界规则' }] },
    ]) {
      await expect(searchWikiAgentKnowledge({ ...input, cursor }, {
        origin: 'https://wiki.example',
        fetch: async () => Response.json({ schemaVersion: 2, data: invalid }),
      })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
  });

  it('does not fabricate pagination when the server only supports V1', async () => {
    await expect(searchWikiAgentKnowledge({ query: '境界' }, {
      origin: 'https://wiki.example',
      fetch: async () => Response.json(agentKnowledgeSearchResponseCodec.encode({
        query: '境界', scope: 'all', version: 'v53', results: [],
      })),
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    await expect(searchWikiAgentKnowledge({ query: '境界' }, {
      origin: 'https://wiki.example',
      fetch: async () => new Response('<h1>Not found</h1>', { status: 404 }),
    })).rejects.toMatchObject({ code: 'INVALID_RESPONSE', status: 404 });
  });

  it('rejects duplicate targets and mismatched or nonadvancing next cursors', async () => {
    const input = { query: '境界', scope: 'lore' as const, version: 'v53' as const, limit: 2 };
    const resource = { scope: 'lore' as const, generatedAt: '2026-09-01T00:00:00Z', provider: 'orama' as const };
    const continuation = {
      ...input, offset: 2, searchRevision: `sha256:${'1'.repeat(64)}`, resources: [resource],
    };
    const results = ['境界', '道基'].map((title, index) => ({
      kind: 'lore' as const, title, version: 'v53' as const,
      category: '境界体系' as const, keys: [],
      canonicalPath: `/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/${10 + index}-${encodeURIComponent(title)}`,
    }));
    const page = { ...input, total: 6, results, nextCursor: encodeAgentKnowledgeSearchCursor(continuation) };
    for (const invalid of [
      { ...page, results: [results[0], results[0]] },
      { ...page, nextCursor: 'not-json' },
      { ...page, nextCursor: null },
      { ...page, nextCursor: encodeAgentKnowledgeSearchCursor({ ...continuation, offset: 4 }) },
      { ...page, nextCursor: encodeAgentKnowledgeSearchCursor({ ...continuation, query: '宗门' }) },
    ]) {
      await expect(searchWikiAgentKnowledge(input, {
        origin: 'https://wiki.example',
        fetch: async () => Response.json({ schemaVersion: 2, data: invalid }),
      })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
    const cursor = encodeAgentKnowledgeSearchCursor(continuation);
    for (const next of [
      { ...continuation, offset: 4, searchRevision: `sha256:${'2'.repeat(64)}` },
      { ...continuation, offset: 4, resources: [{ ...resource, provider: 'substring' as const }] },
    ]) {
      await expect(searchWikiAgentKnowledge({ ...input, cursor }, {
        origin: 'https://wiki.example',
        fetch: async () => Response.json({ schemaVersion: 2, data: {
          ...page, nextCursor: encodeAgentKnowledgeSearchCursor(next),
        } }),
      })).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
    }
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
