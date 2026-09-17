import { describe, expect, it } from 'vitest';
import { DEFAULT_VERSION_KEY } from '@daoyuan/catalog/versioning';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  agentKnowledgeErrorResponseCodec,
  agentKnowledgeReadInputSchema,
  agentKnowledgeReadResponseCodec,
  agentKnowledgeSearchInputSchema,
  agentKnowledgeSearchPageInputSchema,
  agentKnowledgeSearchPageResponseCodec,
  agentKnowledgeSearchResponseCodec,
} from './contracts';
import {
  isAgentKnowledgeCanonicalPath,
  parseAgentKnowledgeCanonicalPath,
} from './paths';

describe('Agent knowledge contracts', () => {
  it('normalizes bounded search input and applies the public defaults', () => {
    expect(agentKnowledgeSearchInputSchema.parse({
      query: '  e\u0301境  ',
    })).toEqual({
      query: 'é境',
      scope: 'all',
      version: DEFAULT_VERSION_KEY,
      limit: 5,
    });

    expect(agentKnowledgeSearchInputSchema.safeParse({ query: ' '.repeat(8) }).success)
      .toBe(false);
    expect(agentKnowledgeSearchInputSchema.safeParse({
      query: '境界',
      limit: 11,
    }).success).toBe(false);
    expect(agentKnowledgeSearchInputSchema.safeParse({
      query: '境界',
      extra: true,
    }).success).toBe(false);
  });

  it('accepts only canonical published character and lore detail paths', () => {
    expect(parseAgentKnowledgeCanonicalPath('/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0'))
      .toEqual({
        kind: 'character',
        version: 'v53',
        title: '林若悠',
        canonicalPath: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      });
    expect(parseAgentKnowledgeCanonicalPath(
      '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    )).toMatchObject({
      kind: 'lore',
      version: 'v53',
      category: '境界体系',
      entryId: 10,
      title: '境界',
    });

    for (const value of [
      'https://wiki.example/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      '/md/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      '/api/v1/catalog/agent/search',
      '/workshop',
      '/v99/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      '/v53/characters/%e6%9e%97%e8%8b%a5%e6%82%a0',
      '/v53/characters/%E0%A4%A',
      `/v53/characters/${String.fromCharCode(0xD800)}`,
      '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?raw=1',
      '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E9%9D%9E%E8%A7%84%E8%8C%83~2f%E6%A0%87%E9%A2%98',
    ]) {
      expect(isAgentKnowledgeCanonicalPath(value), value).toBe(false);
      expect(agentKnowledgeReadInputSchema.safeParse({ canonicalPath: value }).success)
        .toBe(false);
    }
  });

  it('decodes only the strict v1 public search projection', () => {
    const response = agentKnowledgeSearchResponseCodec.encode({
      query: '境界',
      scope: 'lore',
      version: 'v53',
      results: [{
        kind: 'lore',
        title: '境界',
        version: 'v53',
        category: '境界体系',
        keys: ['修为'],
        canonicalPath:
          '/v53/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
      }],
    });
    expect(agentKnowledgeSearchResponseCodec.decode(response)).toEqual(response);
    expect(agentKnowledgeSearchResponseCodec.safeDecode({
      ...response,
      internalRevision: 'sha256:hidden',
    }).success).toBe(false);
    expect(agentKnowledgeSearchResponseCodec.safeDecode({
      ...response,
      data: {
        ...response.data,
        results: [{ ...response.data.results[0], score: 100 }],
      },
    }).success).toBe(false);
    expect(agentKnowledgeSearchResponseCodec.safeDecode({
      ...response,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('requires explicit pagination in v2 without guessing completeness from v1', () => {
    const legacy = { schemaVersion: 1, data: {
      query: '境界', scope: 'all', version: 'v53', results: [],
    } };
    expect(agentKnowledgeSearchResponseCodec.decode(legacy)).toEqual(legacy);
    expect(agentKnowledgeSearchPageResponseCodec.safeDecode(legacy).success).toBe(false);
    expect(agentKnowledgeSearchPageResponseCodec.safeDecode({
      ...legacy, schemaVersion: 2,
    }).success).toBe(false);
    const page = agentKnowledgeSearchPageResponseCodec.encode({
      ...agentKnowledgeSearchInputSchema.parse({ query: '境界' }),
      results: [], total: 0, nextCursor: null,
    });
    expect(page.schemaVersion).toBe(2);
    expect(agentKnowledgeSearchResponseCodec.safeDecode(page).success).toBe(false);
    expect(agentKnowledgeSearchPageResponseCodec.decode({ ...page, extra: true }))
      .toEqual(page);
    expect(agentKnowledgeSearchPageInputSchema.safeParse({
      query: '境界', cursor: '',
    }).success).toBe(false);
    expect(agentKnowledgeSearchPageInputSchema.safeParse({
      query: '境界', cursor: 'a'.repeat(4097),
    }).success).toBe(false);
  });

  it('reads frozen shipped v1 bytes for search, read, and error responses', () => {
    // Frozen bytes of the shipped v1 writers; each decode re-validates the
    // historical shape through the current v1 reader (schema-evolution.md §7.2).
    const frozenSearchResponseBytes = '{"schemaVersion":1,"data":{"query":"林若悠","scope":"characters","version":"v53","results":[{"kind":"character","title":"林若悠","version":"v53","canonicalPath":"/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0","aliases":["雪儿"],"affiliation":"广寒宫","gender":"女","world":"玄天界","realm":"金丹期","realmTier":"金丹期"}]}}';
    expect(decodeFrozenBytes(agentKnowledgeSearchResponseCodec, frozenSearchResponseBytes)).toEqual({
      schemaVersion: 1,
      data: {
        query: '林若悠',
        scope: 'characters',
        version: 'v53',
        results: [{
          kind: 'character',
          title: '林若悠',
          version: 'v53',
          canonicalPath: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
          aliases: ['雪儿'],
          affiliation: '广寒宫',
          gender: '女',
          world: '玄天界',
          realm: '金丹期',
          realmTier: '金丹期',
        }],
      },
    });
    expect(decodeFrozenBytes(agentKnowledgeReadResponseCodec,
      '{"schemaVersion":1,"data":{"canonicalPath":"/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0","markdown":"# 林若悠\\n\\n广寒宫圣女。"}}',
    )).toEqual({
      schemaVersion: 1,
      data: {
        canonicalPath: '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
        markdown: '# 林若悠\n\n广寒宫圣女。',
      },
    });
    expect(decodeFrozenBytes(agentKnowledgeErrorResponseCodec,
      '{"schemaVersion":1,"data":{"error":{"code":"STALE_RESOURCE","message":"资源已过期，请刷新后重试"}}}',
    )).toEqual({
      schemaVersion: 1,
      data: { error: { code: 'STALE_RESOURCE', message: '资源已过期，请刷新后重试' } },
    });
    for (const frozenFutureVersionBytes of [
      '{"schemaVersion":2,"data":{"canonicalPath":"/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0","markdown":"# 林若悠"}}',
      '{"schemaVersion":2,"data":{"error":{"code":"STALE_RESOURCE","message":"资源已过期，请刷新后重试"}}}',
    ]) {
      expect(agentKnowledgeReadResponseCodec.safeDecode(
        JSON.parse(frozenFutureVersionBytes),
      ).success).toBe(false);
      expect(agentKnowledgeErrorResponseCodec.safeDecode(
        JSON.parse(frozenFutureVersionBytes),
      ).success).toBe(false);
    }
  });
});
