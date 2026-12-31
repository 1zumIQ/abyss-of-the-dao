import { afterAll, afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { getBeijingPeriods, getPreviousBeijingWeekId } from '@daoyuan/applause/domain';
import { parseApplauseRankingResponse, parseApplauseWeeklyResponse } from '@daoyuan/applause/protocol';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import {
  GET as WRITE_GET,
  HEAD as WRITE_HEAD,
  OPTIONS as WRITE_OPTIONS,
  PUT as WRITE_PUT,
} from './route';
import {
  GET as RANKINGS_GET,
  HEAD as RANKINGS_HEAD,
  POST as RANKINGS_POST,
} from './rankings/route';
import {
  GET as WEEKLY_GET,
  POST as WEEKLY_POST,
} from './rankings/weekly/route';
import {
  GET as QUOTA_GET,
  HEAD as QUOTA_HEAD,
  POST as QUOTA_POST,
} from './quota/route';
import {
  createWikiApplauseHandlers,
  resetApplauseRuntimeForTests,
  tryResolveWikiRankingsBoard,
} from '@/platform/applause';

const { hmget } = vi.hoisted(() => ({ hmget: vi.fn() }));

vi.mock('@/platform/redis/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/redis/server')>(),
  createWikiRedisStore: () => ({
    hmget,
    createScript() { throw new Error('Public ranking reads must not initialize a Redis script'); },
  }),
}));

describe('applause route integration', () => {
  let consoleErrorSpy: MockInstance<typeof console.error>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('DAOYUAN_ENVIRONMENT', undefined);
    resetApplauseRuntimeForTests();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    resetApplauseRuntimeForTests();
  });

  it('fails closed when the deployment environment is missing', async () => {
    for (const [handler, url] of [
      [RANKINGS_GET, 'https://example.test/api/v1/characters/applause/rankings'],
      [WEEKLY_GET, 'https://example.test/api/v1/characters/applause/rankings/weekly'],
      [QUOTA_GET, 'https://example.test/api/v1/characters/applause/quota'],
    ] as const) {
      const response = await handler(new Request(url));
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('60');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(consoleErrorSpy.mock.calls.map(([message]) => JSON.parse(String(message)))).toEqual([
      expect.objectContaining({ route: 'rankings', method: 'GET', stage: 'config' }),
      expect.objectContaining({ route: 'weekly-rankings', method: 'GET', stage: 'config' }),
      expect.objectContaining({ route: 'quota', method: 'GET', stage: 'config' }),
    ]);
  });

  it('serves public rankings and boards from Redis without an identity secret or Lua', async () => {
    // Node has no edge cache: each read notes that and continues with Redis.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const now = new Date('2026-07-10T12:00:00.000Z');
    // The route modules bind the Wiki handlers to the wall clock; the same Wiki
    // composition built here reads this fixed time instead.
    const { rankingsGet, weeklyGet } = createWikiApplauseHandlers({ now: () => now });
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'development');
    vi.stubEnv('KV_REST_API_URL', 'https://example.upstash.io');
    vi.stubEnv('KV_REST_API_TOKEN', 'fixture-token');
    vi.stubEnv('CONSUMER_SUBJECT_HMAC_SECRET', undefined);
    const { characterId } = ACTIVE_APPLAUSE_CHARACTERS[0];
    hmget.mockImplementation(async (_key: string, ...fields: string[]) => (
      Object.fromEntries(fields.filter((field) => field.endsWith(`:${characterId}`)).map((field) => [field, '7']))
    ));

    const url = 'https://example.test/api/v1/characters/applause';
    const full = await rankingsGet(new Request(`${url}/rankings`));
    const weekly = await weeklyGet(new Request(`${url}/rankings/weekly`));
    expect(full.status).toBe(200);
    expect(weekly.status).toBe(200);
    expect(parseApplauseRankingResponse(await full.json())?.characters[0]).toMatchObject({
      characterId, counts: { week: 7 },
    });
    expect(parseApplauseWeeklyResponse(await weekly.json())?.characters[0]).toEqual({ characterId, week: 7 });

    const periods = getBeijingPeriods(now);
    for (const [kind, id] of [
      ['weekly', getPreviousBeijingWeekId(now)],
      ['monthly', periods.month],
      ['yearly', periods.year],
    ] as const) {
      const board = await tryResolveWikiRankingsBoard(kind, id, () => now);
      expect(board?.entries[0]).toMatchObject({ characterId, count: 7 });
    }

    expect((await QUOTA_GET(new Request(`${url}/quota`))).status).toBe(503);
  });

  it('keeps HEAD bodies empty on a fail-closed response', async () => {
    const response = await RANKINGS_HEAD(new Request(
      'https://example.test/api/v1/characters/applause/rankings',
      { method: 'HEAD' },
    ));
    expect(response.status).toBe(503);
    expect(await response.text()).toBe('');
    const quota = await QUOTA_HEAD(new Request(
      'https://example.test/api/v1/characters/applause/quota',
      { method: 'HEAD' },
    ));
    expect(quota.status).toBe(503);
    expect(await quota.text()).toBe('');
    expect(consoleErrorSpy.mock.calls.map(([message]) => JSON.parse(String(message)))).toEqual([
      expect.objectContaining({ route: 'rankings', method: 'HEAD', stage: 'config' }),
      expect.objectContaining({ route: 'quota', method: 'HEAD', stage: 'config' }),
    ]);
  });

  it('returns the exact application 405 contract for unsupported methods', async () => {
    const writeGet = WRITE_GET(new Request('https://example.test/api/v1/characters/applause'));
    const writeHead = WRITE_HEAD(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'HEAD' },
    ));
    const writeOptions = WRITE_OPTIONS(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'OPTIONS' },
    ));
    const writePut = WRITE_PUT(new Request(
      'https://example.test/api/v1/characters/applause',
      { method: 'PUT' },
    ));
    const rankingsPost = RANKINGS_POST(new Request(
      'https://example.test/api/v1/characters/applause/rankings',
      { method: 'POST' },
    ));
    const weeklyPost = WEEKLY_POST(new Request(
      'https://example.test/api/v1/characters/applause/rankings/weekly',
      { method: 'POST' },
    ));
    const quotaPost = QUOTA_POST(new Request(
      'https://example.test/api/v1/characters/applause/quota',
      { method: 'POST' },
    ));

    for (const response of [writeGet, writeHead, writeOptions, writePut]) {
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('POST');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(await writeHead.text()).toBe('');
    for (const response of [rankingsPost, weeklyPost, quotaPost]) {
      expect(response.status).toBe(405);
      expect(response.headers.get('Allow')).toBe('GET, HEAD');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
