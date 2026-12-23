import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWikiRedisStoreFromClient } from '@/platform/redis/server';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  APPLAUSE_SCHEMA_VERSION,
} from '@daoyuan/applause/protocol';
import type { ApplauseRankingSnapshotCache } from '@daoyuan/applause/server/ranking-cache';
import { createApplauseRankingSnapshotService, type ApplauseRankingSnapshots } from '@daoyuan/applause/server/ranking-snapshots';
import type { ApplauseRepository } from '@daoyuan/applause/application';
import {
  applauseMethodNotAllowed,
  type ApplauseFailureLog,
  type ApplauseRuntimeServices,
} from '@daoyuan/applause/server/http';
import { ApplauseStorageError } from '@daoyuan/applause/server/redis';
import { FAILURE_ID_HEADER } from '@daoyuan/monitoring/failure-reference';
import { createServerFailureRecord, type ServerFailureRecord } from '@daoyuan/monitoring/failure-record';
import { createWikiApplauseHandlers as createApplauseHandlers } from './handlers';

const NOW = new Date('2026-07-10T12:00:00.000Z');
const WEEKLY_URL = 'https://example.test/api/v1/characters/applause/rankings/weekly';
const RANKINGS_URL = 'https://example.test/api/v1/characters/applause/rankings';
const QUOTA_URL = 'https://example.test/api/v1/characters/applause/quota';
const WRITE_URL = 'https://example.test/api/v1/characters/applause';
const WRITE_ORIGIN = 'https://example.test';
const QUOTA = {
  appliedDelta: 27,
  characters: [],
  redisNowMs: NOW.getTime(),
  resetAtMs: Date.parse('2026-07-10T16:00:00.000Z'),
};

afterEach(() => {
  vi.unstubAllEnvs();
});

function writePost(
  body: string,
  headers: HeadersInit = {},
): Request {
  return new Request(WRITE_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: WRITE_ORIGIN,
      'Sec-Fetch-Site': 'same-origin',
      ...headers,
    },
    body,
  });
}

function runtime(options: {
  repository?: Partial<ApplauseRepository>;
  rankingSnapshots?: Partial<ApplauseRankingSnapshots>;
  authenticateAccount?: ApplauseRuntimeServices['authenticateAccount'];
  admitSiteRequest?: ApplauseRuntimeServices['admitSiteRequest'];
} = {}): ApplauseRuntimeServices {
  const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };
  const repository: ApplauseRepository = {
    readPeriodRankings: async (ids) => new Map(ids.map((id) => [
      id,
      id === ACTIVE_APPLAUSE_CHARACTERS[0].characterId ? 5 : 0,
    ])),
    readRankings: async (ids) => new Map(ids.map((id) => [id, counts])),
    readQuota: async () => QUOTA,
    apply: async (increments) => ({
      kind: 'applied',
      applied: increments.map((increment) => ({ ...increment, counts })),
      quota: QUOTA,
    }),
    ...options.repository,
  };
  const emptyCache: ApplauseRankingSnapshotCache = {
    getWeekly: async () => undefined,
    setWeekly: async () => undefined,
    getFull: async () => undefined,
    setFull: async () => undefined,
  };
  const rankingSnapshots = createApplauseRankingSnapshotService(repository, emptyCache, {
    schedule(task) {
      void task();
    },
  });
  return {
    config: {
      environment: 'development',
    },
    admitSiteRequest: options.admitSiteRequest ?? (async () => ({ allowed: true })),
    authenticateAccount: options.authenticateAccount ?? (async () => ({ identifier: 'account' })),
    repository,
    rankingSnapshots: {
      readWeekly: rankingSnapshots.readWeekly.bind(rankingSnapshots),
      readFull: rankingSnapshots.readFull.bind(rankingSnapshots),
      ...options.rankingSnapshots,
    },
  };
}

describe('applause API handlers', () => {
  it('returns sorted weekly rankings with exact CDN headers, no names, and no CORS', async () => {
    const handlers = createApplauseHandlers({ getRankingServices: () => runtime(), now: () => NOW });
    const response = await handlers.weeklyGet(new Request(WEEKLY_URL));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cache-Tag')).toBeNull();
    expect(response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER)).toBe('0');
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    const body = await response.json();
    expect(Object.keys(body)).toEqual(['schemaVersion', 'data']);
    expect(body.schemaVersion).toBe(APPLAUSE_SCHEMA_VERSION);
    expect(body.data.asOf).toBe(NOW.toISOString());
    expect(body.data.timezone).toBe('Asia/Shanghai');
    expect(body.data.periods).toEqual({ week: '2026-W28' });
    expect(body.data.characters[0]).toEqual(expect.objectContaining({ week: 5 }));
    expect(body.data.characters[0]).not.toHaveProperty('name');
    expect(body.data.characters[0]).not.toHaveProperty('total');
    expect(body.data.characters[0]).not.toHaveProperty('rank');
    expect(body.data.characters[0]).not.toHaveProperty('badgeTier');
    expect(body.data.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(body.data).not.toHaveProperty('featuredTopByVersion');
    expect(body.data.characters.map((item: { characterId: number }) => item.characterId)).toEqual(
      [...body.data.characters.map((item: { characterId: number }) => item.characterId)]
        .sort((a, b) => a - b),
    );
  });

  it('preserves a cached snapshot age and forbids shared response storage', async () => {
    const cachedAt = new Date(NOW.getTime() - 4_000);
    const periods = { week: '2026-W28' } as const;
    const readWeekly = vi.fn(async () => ({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: cachedAt.toISOString(),
      timezone: 'Asia/Shanghai' as const,
      periods,
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 1 })),
    }));
    const handlers = createApplauseHandlers({
      getRankingServices: () => runtime({ rankingSnapshots: { readWeekly } }),
      now: () => NOW,
    });

    const response = await handlers.weeklyGet(new Request(WEEKLY_URL));

    expect(response.status).toBe(200);
    expect(response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER)).toBe('4');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect((await response.json()).data.asOf).toBe(cachedAt.toISOString());
  });

  it('disables CDN storage when only delivery headroom remains', async () => {
    const cachedAt = new Date(
      NOW.getTime() - (APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS + 500),
    );
    const readWeekly = async () => ({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      asOf: cachedAt.toISOString(),
      timezone: 'Asia/Shanghai' as const,
      periods: { week: '2026-W28' },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({ characterId, week: 1 })),
    });
    const handlers = createApplauseHandlers({
      getRankingServices: () => runtime({ rankingSnapshots: { readWeekly } }),
      now: () => NOW,
    });

    const response = await handlers.weeklyGet(new Request(WEEKLY_URL));

    expect(response.status).toBe(200);
    expect(response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER)).toBe('297');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
  });

  it('returns one complete five-dimensional rankings snapshot without derived fields', async () => {
    const readRankings = vi.fn(runtime().repository.readRankings);
    const handlers = createApplauseHandlers({
      getRankingServices: () => runtime({ repository: { readRankings } }),
      now: () => NOW,
    });
    const response = await handlers.rankingsGet(new Request(RANKINGS_URL));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    const body = await response.json();
    expect(body.schemaVersion).toBe(APPLAUSE_SCHEMA_VERSION);
    expect(body.data.asOf).toBe(NOW.toISOString());
    expect(body.data.periods).toEqual({
      day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026',
    });
    expect(body.data.characters).toHaveLength(ACTIVE_APPLAUSE_CHARACTERS.length);
    expect(body.data.characters[0]).toEqual({
      characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
      counts: { day: 1, week: 2, month: 3, year: 4, total: 5 },
    });
    expect(body.data.characters[0]).not.toHaveProperty('name');
    expect(body.data.characters[0]).not.toHaveProperty('rank');
    expect(body.data.characters[0]).not.toHaveProperty('badgeTier');
    expect(readRankings).toHaveBeenCalledWith(
      ACTIVE_APPLAUSE_CHARACTERS.map((character) => character.characterId),
      { day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026' },
    );
  });

  it('rejects rankings query parameters without initializing Redis and strips HEAD bodies', async () => {
    const getRankingServices = vi.fn(() => runtime());
    const handlers = createApplauseHandlers({ getRankingServices, now: () => NOW });
    const invalidWeekly = await handlers.weeklyGet(new Request(`${WEEKLY_URL}?x=1`));
    const invalidFull = await handlers.rankingsGet(new Request(`${RANKINGS_URL}?x=1`));
    expect(invalidWeekly.status).toBe(400);
    expect(invalidFull.status).toBe(400);
    expect(getRankingServices).not.toHaveBeenCalled();
    const weeklyHead = await handlers.weeklyGet(
      new Request(WEEKLY_URL, { method: 'HEAD' }),
      true,
    );
    const rankingsHead = await handlers.rankingsGet(
      new Request(RANKINGS_URL, { method: 'HEAD' }),
      true,
    );
    expect(await weeklyHead.text()).toBe('');
    expect(await rankingsHead.text()).toBe('');
    expect(weeklyHead.status).toBe(200);
    expect(rankingsHead.status).toBe(200);
  });

  it('returns a header-only private quota snapshot and shares it with HEAD', async () => {
    const readQuota = vi.fn(async () => QUOTA);
    const authenticateAccount = vi.fn(async () => ({ identifier: 'account' }));
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => ({
        ...runtime({ repository: { readQuota } }),
        authenticateAccount,
      }),
    });
    const requestHeaders = {
      'x-vercel-forwarded-for': '203.0.113.7',
      'x-vercel-ja4-digest': 't13d1516h2_example',
    };
    const response = await handlers.quotaGet(new Request(QUOTA_URL, { headers: requestHeaders }));
    const head = await handlers.quotaGet(new Request(QUOTA_URL, {
      method: 'HEAD',
      headers: requestHeaders,
    }), true);

    for (const item of [response, head]) {
      expect(item.status).toBe(204);
      expect(item.headers.get('Content-Type')).toBeNull();
      expect(item.headers.get('Cache-Control')).toBe('private, no-store');
      expect(item.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
      expect(item.headers.get('Date')).toBe('Fri, 10 Jul 2026 12:00:00 GMT');
      expect(item.headers.get('RateLimit')).toBe('"applause-day";r=173;t=14400');
      await expect(item.text()).resolves.toBe('');
    }
    expect(readQuota).toHaveBeenCalledTimes(2);
    expect(readQuota).toHaveBeenCalledWith('account', undefined);
    expect(authenticateAccount).toHaveBeenCalledTimes(2);
    expect(authenticateAccount).toHaveBeenNthCalledWith(1, expect.any(Request));
    expect(authenticateAccount).toHaveBeenNthCalledWith(2, expect.any(Request));
  });

  it('rejects quota query parameters before runtime initialization', async () => {
    const getRuntimeServices = vi.fn(() => runtime());
    const handlers = createApplauseHandlers({ getRuntimeServices });
    const response = await handlers.quotaGet(new Request(`${QUOTA_URL}?x=1`));
    expect(response.status).toBe(400);
    expect(getRuntimeServices).not.toHaveBeenCalled();
  });

  it('returns account and selected-character quota for a scoped request', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const scopedQuota = {
      ...QUOTA,
      characters: [{ characterId: character.characterId, appliedDelta: 38 }],
    };
    const readQuota = vi.fn(async () => scopedQuota);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { readQuota } }),
    });

    const response = await handlers.quotaGet(new Request(
      `${QUOTA_URL}?characterId=${character.characterId}`,
    ));

    expect(response.status).toBe(204);
    expect(response.headers.get('RateLimit')).toBe(
      `"applause-day";r=173;t=14400, `
      + `"applause-character-day";id=${character.characterId};r=42;t=14400`,
    );
    expect(readQuota).toHaveBeenCalledWith('account', character.characterId);
  });

  it('rejects an invalid POST after authentication but before a Redis write', async () => {
    const apply = vi.fn(runtime().repository.apply);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { apply } }),
      now: () => NOW,
    });
    const response = await handlers.post(writePost(JSON.stringify({ schemaVersion: 3, data: { increments: [] } })));
    expect(response.status).toBe(400);
    expect(apply).not.toHaveBeenCalled();
  });

  it('requires an account for quota and writes without touching Redis', async () => {
    const readQuota = vi.fn(async () => QUOTA);
    const apply = vi.fn(runtime().repository.apply);
    const admitSiteRequest = vi.fn();
    const services = runtime({
      admitSiteRequest,
      repository: { readQuota, apply },
      authenticateAccount: async () => null,
    });
    const handlers = createApplauseHandlers({ getRuntimeServices: () => services, now: () => NOW });
    const quota = await handlers.quotaGet(new Request(QUOTA_URL));
    const head = await handlers.quotaGet(new Request(QUOTA_URL, { method: 'HEAD' }), true);
    const post = await handlers.post(writePost(JSON.stringify({
      schemaVersion: 3,
      data: { increments: [{ characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId, delta: 1 }] },
    })));

    for (const response of [quota, post]) {
      expect(response.status).toBe(401);
      await expect(response.json()).resolves.toEqual({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        data: { error: { code: 'UNAUTHORIZED', message: "Sign in with Discord first" } },
      });
      expect(response.headers.get('RateLimit')).toBeNull();
    }
    expect(head.status).toBe(401);
    await expect(head.text()).resolves.toBe('');
    expect(admitSiteRequest).not.toHaveBeenCalled();
    expect(readQuota).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('returns the site quota denial for quota GET, quota HEAD and POST before business storage', async () => {
    const readQuota = vi.fn(async () => QUOTA);
    const apply = vi.fn(runtime().repository.apply);
    const admitSiteRequest = vi.fn<ApplauseRuntimeServices['admitSiteRequest']>(
      async () => ({ allowed: false, retryAfterSeconds: 17 }),
    );
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { readQuota, apply }, admitSiteRequest }),
      // Pin the 1% RATE_LIMITED log sampling off; this test asserts the
      // response contract, not logging.
      random: () => 1,
    });

    const quota = await handlers.quotaGet(new Request(QUOTA_URL));
    const head = await handlers.quotaGet(new Request(QUOTA_URL, { method: 'HEAD' }), true);
    const write = await handlers.post(writePost('{}'));
    for (const response of [quota, head, write]) {
      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('17');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    await expect(head.text()).resolves.toBe('');
    expect(admitSiteRequest.mock.calls).toEqual([['account'], ['account'], ['account']]);
    expect(readQuota).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects missing or foreign Origin before body parse and Redis', async () => {
    const getRuntimeServices = vi.fn(() => runtime());
    const handlers = createApplauseHandlers({ getRuntimeServices, now: () => NOW });
    const missing = await handlers.post(new Request(WRITE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 3, data: { increments: [{ characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId, delta: 1 }] } }),
    }));
    const foreign = await handlers.post(writePost(
      JSON.stringify({ schemaVersion: 3, data: { increments: [{ characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId, delta: 1 }] } }),
      { Origin: 'https://evil.example' },
    ));
    const crossSite = await handlers.post(writePost(
      JSON.stringify({ schemaVersion: 3, data: { increments: [{ characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId, delta: 1 }] } }),
      { 'Sec-Fetch-Site': 'cross-site' },
    ));
    for (const response of [missing, foreign, crossSite]) {
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        schemaVersion: APPLAUSE_SCHEMA_VERSION,
        data: { error: { code: 'FORBIDDEN', message: "Request origin is not supported" } },
      });
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(getRuntimeServices).not.toHaveBeenCalled();
  });

  it('keeps the Applause migration origin scoped to its write endpoint', async () => {
    vi.stubEnv('APPLAUSE_ALLOWED_ORIGINS', 'https://applause-migration.example');
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const apply = vi.fn(runtime().repository.apply);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { apply } }),
      now: () => NOW,
    });
    const response = await handlers.post(new Request(WRITE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://applause-migration.example',
      },
      body: JSON.stringify({
        schemaVersion: 3,
        data: { increments: [{ characterId: character.characterId, delta: 1 }] },
      }),
    }));

    expect(response.status).toBe(200);
    expect(apply).toHaveBeenCalledOnce();
  });

  it('preserves POST order and uses one request-start time for periods and appliedAt', async () => {
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const apply = vi.fn(runtime().repository.apply);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { apply } }),
      now: () => NOW,
    });
    const response = await handlers.post(writePost(JSON.stringify({
      schemaVersion: 3,
      data: { increments: [
        { characterId: second.characterId, delta: 2 },
        { characterId: first.characterId, delta: 1 },
      ] },
    })));
    expect(response.status).toBe(200);
    expect(response.headers.get('Date')).toBe('Fri, 10 Jul 2026 12:00:00 GMT');
    expect(response.headers.get('RateLimit')).toBe('"applause-day";r=173;t=14400');
    const body = await response.json();
    expect(body.schemaVersion).toBe(APPLAUSE_SCHEMA_VERSION);
    expect(body.data.appliedAt).toBe(NOW.toISOString());
    expect(body.data.applied.map((item: { characterId: number }) => item.characterId)).toEqual([
      second.characterId,
      first.characterId,
    ]);
    expect(apply.mock.calls[0][1]).toEqual({
      day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026',
    });
    expect(apply.mock.calls[0][2]).toBe('account');
  });

  it('returns account and requested-character quota on quota rejection', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const exhausted = {
      ...QUOTA,
      appliedDelta: 210,
      characters: [{ characterId: character.characterId, appliedDelta: 80 }],
    };
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: {
          apply: async () => ({ kind: 'quota-rate-limited', quota: exhausted }),
        },
      }),
      now: () => NOW,
      // Pin the 1% RATE_LIMITED log sampling off; this test asserts the
      // response contract, not logging.
      random: () => 1,
    });
    const response = await handlers.post(writePost(JSON.stringify({
      schemaVersion: 3,
      data: { increments: [{ characterId: character.characterId, delta: 1 }] },
    })));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('14400');
    expect(response.headers.get('RateLimit')).toBe(
      `"applause-day";r=0;t=14400, `
      + `"applause-character-day";id=${character.characterId};r=0;t=14400`,
    );
    expect(response.headers.get('Date')).toBe('Fri, 10 Jul 2026 12:00:00 GMT');
  });

  it('records one in a hundred rate-limited responses with its sample rate', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const exhausted = {
      ...QUOTA,
      appliedDelta: 210,
      characters: [{ characterId: character.characterId, appliedDelta: 80 }],
    };
    const logs: ApplauseFailureLog[] = [];
    const handlersAt = (sample: number) => createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: {
          apply: async () => ({ kind: 'quota-rate-limited', quota: exhausted }),
        },
      }),
      now: () => NOW,
      random: () => sample,
      logFailure: (record) => logs.push(record),
    });
    const body = JSON.stringify({
      schemaVersion: 3,
      data: { increments: [{ characterId: character.characterId, delta: 1 }] },
    });

    const skipped = await handlersAt(0.01).post(writePost(body));
    expect(skipped.status).toBe(429);
    expect(logs).toEqual([]);

    const sampled = await handlersAt(0.0099).post(writePost(body));
    expect(sampled.status).toBe(429);
    expect(logs).toEqual([expect.objectContaining({
      errorCode: 'RATE_LIMITED',
      stage: 'write-limit',
      sampleRate: 0.01,
    })]);
  });

  it('maps a global write fuse denial to fail-closed 503 with the script retry budget', async () => {
    const logs: (ApplauseFailureLog & { level?: string })[] = [];
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: { apply: async () => ({ kind: 'global-rate-limited', retryAfterMs: 10_000 }) },
      }),
      now: () => NOW,
      logFailure: (record, _error, level) => logs.push({ ...record, level }),
    });
    const response = await handlers.post(writePost(JSON.stringify({
      schemaVersion: 3,
      data: { increments: [{ characterId: character.characterId, delta: 1 }] },
    })));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('10');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: "Service is temporarily unavailable",
          retryAfterSeconds: 10,
        },
      },
    });
    expect(logs).toEqual([
      expect.objectContaining({ stage: 'write-limit', errorCode: 'SERVICE_UNAVAILABLE', level: 'warning' }),
    ]);
  });

  it('caps global fuse Retry-After at 60 seconds', async () => {
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: { apply: async () => ({ kind: 'global-rate-limited', retryAfterMs: 120_000 }) },
      }),
      now: () => NOW,
      logFailure: () => undefined,
    });
    const response = await handlers.post(writePost(JSON.stringify({
      schemaVersion: 3,
      data: { increments: [{ characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId, delta: 1 }] },
    })));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('60');
  });

  it.each([
    ['authentication', { authenticateAccount: async () => { throw new Error('principal read failed'); } }, 'authentication-failed'],
    ['auth-rate-limit', { admitSiteRequest: async () => { throw new DOMException('late', 'TimeoutError'); } }, 'timeout'],
    ['read-store', { repository: { readQuota: async () => { throw new ApplauseStorageError('account-state-invalid', { characterCount: 0 }); } } }, 'account-state-invalid'],
    ['response', { repository: { readQuota: async () => null as never } }, undefined],
  ] as const)('records a failed service at the %s step with its reason and sends no failure ID', async (stage, options, reason) => {
    const logFailure = vi.fn();
    const handlers = createApplauseHandlers({ getRuntimeServices: () => runtime(options), logFailure });
    const response = await handlers.quotaGet(new Request(QUOTA_URL));
    expect(response.status).toBe(503);
    expect(response.headers.has(FAILURE_ID_HEADER)).toBe(false);
    expect(logFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ stage, ...(reason === undefined ? {} : { reason }) }), expect.any(Error), 'error',
    );
  });

  it('fails closed on missing config and logs the original exception', async () => {
    const logs: ServerFailureRecord[] = [];
    const handlers = createApplauseHandlers({
      getRankingServices: () => { throw new Error('Applause runtime composition failed: Redis URL missing'); },
      logFailure: (record, error) => logs.push(createServerFailureRecord('wiki', record, error)),
    });
    const response = await handlers.weeklyGet(new Request(WEEKLY_URL));
    expect(response.status).toBe(503);
    expect(await response.clone().text()).not.toContain('Redis URL missing');
    expect(await response.json()).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: "Service is temporarily unavailable",
          retryAfterSeconds: 60,
        },
      },
    });
    expect(logs[0]).toMatchObject({
      environment: 'invalid', operation: 'read_applause_weekly_rankings', stage: 'config', errorType: 'Error',
      exception: { name: 'Error', message: 'Applause runtime composition failed: Redis URL missing' },
    });
  });

  it('deduplicates repeated service failures without suppressing responses', async () => {
    const logs: ServerFailureRecord[] = [];
    let nowMono = 0;
    const redis = createWikiRedisStoreFromClient({
      hmget: async () => { throw new Error('Upstash HMGET failed'); },
    } as never);
    const handlers = createApplauseHandlers({
      getRankingServices: () => runtime({
        rankingSnapshots: { readWeekly: async () => { await redis.hmget('ranking-key', 'count'); throw new Error('unreachable'); } },
      }),
      now: () => NOW,
      logFailure: (record, error) => logs.push(createServerFailureRecord('wiki', record, error)),
      monotonicNow: () => nowMono,
    });
    const request = () => new Request(WEEKLY_URL);

    expect((await handlers.weeklyGet(request())).status).toBe(503);
    expect((await handlers.weeklyGet(request())).status).toBe(503);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ phase: 'wiki.redis.hmget', durationMs: expect.any(Number) });
    expect(JSON.stringify(logs[0]?.exception)).toContain('Upstash HMGET failed');

    expect(logs[0]).not.toHaveProperty('suppressedRecords');

    nowMono = 30_000;
    expect((await handlers.weeklyGet(request())).status).toBe(503);
    expect(logs).toHaveLength(2);
    // The next record counts the identical failure answered without one.
    expect(logs[1]).toMatchObject({ suppressedRecords: 1 });
  });

  it('normalizes arbitrary methods before structured logging', async () => {
    const logs: ApplauseFailureLog[] = [];
    const handlers = createApplauseHandlers({
      getRankingServices: () => { throw new Error('private upstream detail'); },
      logFailure: (record) => logs.push(record),
    });

    await handlers.weeklyGet(new Request(WEEKLY_URL, {
      method: 'CUSTOM-METHOD',
    }));
    expect(logs).toEqual([expect.objectContaining({ method: 'OTHER' })]);
  });

  it('returns exact resource Allow headers for application 405 responses', async () => {
    const write = applauseMethodNotAllowed('write', 'OPTIONS');
    const rankings = applauseMethodNotAllowed('rankings', 'POST');
    const head = applauseMethodNotAllowed('write', 'HEAD');
    expect(write.headers.get('Allow')).toBe('POST');
    expect(rankings.headers.get('Allow')).toBe('GET, HEAD');
    expect(write.headers.get('Cache-Control')).toBe('no-store');
    expect(await head.text()).toBe('');
  });
});
