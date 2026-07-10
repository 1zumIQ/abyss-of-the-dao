import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import type { ApplauseRuntimeServices } from './runtime';
import type { ApplauseRateLimiters } from './rate-limit';
import type { ApplauseCountStore } from './store';
import { applauseMethodNotAllowed, createApplauseHandlers, type ApplauseFailureLog } from './handler';

const NOW = new Date('2026-07-10T12:00:00.000Z');

function allowedRateLimiters(overrides: Partial<ApplauseRateLimiters> = {}): ApplauseRateLimiters {
  const allowed = async () => ({ kind: 'allowed' as const });
  return {
    sourceRead: allowed,
    globalRead: allowed,
    sourceWrite: allowed,
    globalWrite: allowed,
    sourceDelta10s: allowed,
    sourceDelta10m: allowed,
    sourceDelta24h: allowed,
    globalDelta1m: allowed,
    ...overrides,
  };
}

function runtime(options: {
  countStore?: Partial<ApplauseCountStore>;
  rateLimiters?: Partial<ApplauseRateLimiters>;
} = {}): ApplauseRuntimeServices {
  const counts = { day: 1, week: 2, month: 3, year: 4, total: 5 };
  return {
    config: {
      environment: 'development',
      redisUrl: 'https://example.test',
      redisToken: 'token',
      ipHmacSecret: new Uint8Array(32),
    },
    identifySource: () => ({ identifier: 'source', unknown: false }),
    rateLimiters: allowedRateLimiters(options.rateLimiters),
    countStore: {
      readTotals: async (ids) => new Map(ids.map((id) => [id, id === ACTIVE_APPLAUSE_CHARACTERS[0].characterId ? 5 : 0])),
      readCharacter: async () => counts,
      apply: async (increments) => increments.map((increment) => ({ ...increment, counts })),
      ...options.countStore,
    },
  };
}

describe('applause API handlers', () => {
  it('returns sorted bulk totals with exact CDN headers and no CORS', async () => {
    const handlers = createApplauseHandlers({ getRuntimeServices: () => runtime(), now: () => NOW });
    const response = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe('public, s-maxage=5, stale-while-revalidate=10');
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    const body = await response.json();
    expect(body.asOf).toBe(NOW.toISOString());
    expect(body.characters).toHaveLength(166);
    expect(body.characters.map((item: { characterId: number }) => item.characterId)).toEqual(
      [...body.characters.map((item: { characterId: number }) => item.characterId)].sort((a, b) => a - b),
    );
  });

  it('runs read limits before rejecting query parameters and strips HEAD bodies', async () => {
    const calls: string[] = [];
    const services = runtime({ rateLimiters: {
      sourceRead: async () => { calls.push('source'); return { kind: 'allowed' }; },
      globalRead: async () => { calls.push('global'); return { kind: 'allowed' }; },
    } });
    const handlers = createApplauseHandlers({ getRuntimeServices: () => services, now: () => NOW });
    const invalid = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause?x=1'));
    expect(invalid.status).toBe(400);
    expect(calls).toEqual(['source', 'global']);
    const head = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause', { method: 'HEAD' }), true);
    expect(await head.text()).toBe('');
    expect(head.status).toBe(200);
  });

  it('accepts only a canonical active name for single GET', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({ getRuntimeServices: () => runtime(), now: () => NOW });
    expect((await handlers.singleGet(
      new Request(`https://example.test/api/v1/characters/${encodeURIComponent(character.name)}/applause`),
      character.name,
    )).status).toBe(200);
    expect((await handlers.singleGet(
      new Request('https://example.test/api/v1/characters/not-canonical/applause'),
      'not-canonical',
    )).status).toBe(404);
  });

  it('preserves POST order and uses one request-start time for periods and appliedAt', async () => {
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const apply = jest.fn(runtime().countStore.apply);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ countStore: { apply } }),
      now: () => NOW,
    });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schemaVersion: 1,
        increments: [
          { characterId: second.characterId, delta: 2 },
          { characterId: first.characterId, delta: 1 },
        ],
      }),
    }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.appliedAt).toBe(NOW.toISOString());
    expect(body.applied.map((item: { characterId: number }) => item.characterId)).toEqual([
      second.characterId,
      first.characterId,
    ]);
    expect(apply.mock.calls[0][1]).toEqual({
      day: '2026-07-10', week: '2026-W28', month: '2026-07', year: '2026',
    });
  });

  it('prioritizes an operational delta failure over another window denial', async () => {
    const logs: ApplauseFailureLog[] = [];
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ rateLimiters: {
        sourceDelta10s: async () => ({ kind: 'denied', resetAt: NOW.getTime() + 1000 }),
        sourceDelta10m: async () => ({ kind: 'unavailable' }),
      } }),
      now: () => NOW,
      logFailure: (record) => logs.push(record),
    });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 1, increments: [{ characterId: character.characterId, delta: 1 }] }),
    }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(logs).toEqual([expect.objectContaining({ stage: 'source-delta-limit', errorCode: 'SERVICE_UNAVAILABLE' })]);
  });

  it('fails closed on missing config without leaking details', async () => {
    const logs: ApplauseFailureLog[] = [];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => { throw new Error('secret URL and person 62'); },
      logFailure: (record) => logs.push(record),
    });
    const response = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause'));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      error: { code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用', retryAfterSeconds: 60 },
    });
    expect(JSON.stringify(logs)).not.toContain('secret URL');
    expect(logs[0]).toEqual(expect.objectContaining({ environment: 'invalid', stage: 'config' }));
  });

  it('returns exact resource Allow headers for application 405 responses', async () => {
    const bulk = applauseMethodNotAllowed('bulk', 'OPTIONS');
    const single = applauseMethodNotAllowed('single', 'POST');
    expect(bulk.headers.get('Allow')).toBe('GET, HEAD, POST');
    expect(single.headers.get('Allow')).toBe('GET, HEAD');
    expect(bulk.headers.get('Cache-Control')).toBe('no-store');
  });
});

