import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseRankingResponse,
  type ApplauseWeeklySnapshot,
} from '@daoyuan/applause/protocol';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';

import { createWikiProviderRankingCache } from './ranking-cache';

const AS_OF = '2026-07-10T12:00:00.000Z';
const PERIODS = getBeijingPeriods(new Date(AS_OF));

function weeklySnapshot(): ApplauseWeeklySnapshot {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: AS_OF,
    timezone: 'Asia/Shanghai',
    periods: { week: PERIODS.week },
    characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 2 })),
  };
}

function fullSnapshot(): ApplauseRankingResponse {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    asOf: AS_OF,
    timezone: 'Asia/Shanghai',
    periods: PERIODS,
    characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({
      characterId,
      counts: { day: 1, week: 2, month: 3, year: 4, total: 5 },
    })),
  };
}

let current = Date.parse(AS_OF);
const now = () => current;

beforeEach(() => {
  current = Date.parse(AS_OF);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Wiki Cloudflare ranking cache', () => {
  it('reuses both snapshot kinds across instances and isolates environments', async () => {
    const stored = new Map<string, Response>();
    vi.stubGlobal('caches', {
      default: {
        match: async (request: Request) => stored.get(request.url)?.clone(),
        put: async (request: Request, response: Response) => { stored.set(request.url, response); },
      },
    });
    const cache = createWikiProviderRankingCache({ environment: 'preview', now });
    await cache.setWeekly(weeklySnapshot());
    await cache.setFull(fullSnapshot());

    current = Date.parse(AS_OF) + 295_000;
    const otherInstance = createWikiProviderRankingCache({ environment: 'preview', now });
    await expect(otherInstance.getWeekly(PERIODS.week)).resolves.toEqual(weeklySnapshot());
    await expect(otherInstance.getFull(PERIODS)).resolves.toEqual(fullSnapshot());
    const production = createWikiProviderRankingCache({ environment: 'production', now });
    await expect(production.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(production.getFull(PERIODS)).resolves.toBeUndefined();

    // Even if an edge entry survives, the owner enforces the delivery headroom.
    current = Date.parse(AS_OF) + 296_000;
    await expect(otherInstance.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(otherInstance.getFull(PERIODS)).resolves.toBeUndefined();
  });

  it('treats malformed or invalid cached snapshots as misses and ignores failed writes', async () => {
    let response = new Response('invalid JSON');
    vi.stubGlobal('caches', {
      default: {
        match: async () => response.clone(),
        put: async () => { throw new Error('cache unavailable'); },
      },
    });
    const cache = createWikiProviderRankingCache({ environment: 'preview', now });
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    response = Response.json({ schemaVersion: APPLAUSE_SCHEMA_VERSION });
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();
    await expect(cache.setWeekly(weeklySnapshot())).resolves.toBeUndefined();
    await expect(cache.setFull(fullSnapshot())).resolves.toBeUndefined();
  });
  it('keeps reads and writes best effort without a Workers cache', async () => {
    vi.stubGlobal('caches', undefined);
    const cache = createWikiProviderRankingCache({ environment: 'preview', now });
    await expect(cache.getWeekly(PERIODS.week)).resolves.toBeUndefined();
    await expect(cache.getFull(PERIODS)).resolves.toBeUndefined();
    await expect(cache.setWeekly(weeklySnapshot())).resolves.toBeUndefined();
    await expect(cache.setFull(fullSnapshot())).resolves.toBeUndefined();
  });
});
