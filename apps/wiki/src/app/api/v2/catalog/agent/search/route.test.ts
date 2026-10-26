// @vitest-environment node

import {
  agentKnowledgeSearchResponseCodec,
  agentKnowledgeSearchPageResponseCodec,
} from '@daoyuan/publishing/agent-knowledge/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET as getLegacySearch } from '@/app/api/v1/catalog/agent/search/route';

import { GET } from './route';

describe('Wiki Agent search versioned routes', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps the shipped route while serving pagination at the new route', async () => {
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'true');
    const query = '?query=%E6%9E%97%E8%8B%A5%E6%82%A0&scope=characters';
    const legacy = await getLegacySearch(new Request(`https://wiki.example/api/v1/catalog/agent/search${query}`));
    const current = await GET(new Request(`https://wiki.example/api/v2/catalog/agent/search${query}`));
    const legacyResult = agentKnowledgeSearchResponseCodec.decode(await legacy.json());
    const page = agentKnowledgeSearchPageResponseCodec.decode(await current.json());

    expect(legacyResult.schemaVersion).toBe(1);
    expect(page.schemaVersion).toBe(2);
    expect(page.data.results).toEqual(legacyResult.data.results);
    expect(page.data.results.length).toBeGreaterThan(0);
  });
});
