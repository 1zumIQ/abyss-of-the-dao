import { ACTIVE_APPLAUSE_CHARACTERS } from '../../applause/registry';
import type { ApplauseRuntimeServices } from './runtime';
import type { ApplauseRepository } from './store';
import { applauseMethodNotAllowed, createApplauseHandlers, type ApplauseFailureLog } from './handler';

const NOW = new Date('2026-07-10T12:00:00.000Z');

function runtime(options: {
  repository?: Partial<ApplauseRepository>;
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
    repository: {
      readWeeks: async (ids) => new Map(ids.map((id) => [id, id === ACTIVE_APPLAUSE_CHARACTERS[0].characterId ? 5 : 0])),
      readCharacter: async () => counts,
      apply: async (increments) => ({
        kind: 'applied',
        applied: increments.map((increment) => ({ ...increment, counts })),
      }),
      ...options.repository,
    },
  };
}

describe('applause API handlers', () => {
  it('returns sorted bulk week counts with exact CDN headers and no CORS', async () => {
    const handlers = createApplauseHandlers({ getRuntimeServices: () => runtime(), now: () => NOW });
    const response = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause'));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('Vercel-CDN-Cache-Control')).toBe('public, s-maxage=60');
    expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
    const body = await response.json();
    expect(body.asOf).toBe(NOW.toISOString());
    expect(body.timezone).toBe('Asia/Shanghai');
    expect(body.periods).toEqual({ week: '2026-W28' });
    expect(body.characters[0]).toEqual(expect.objectContaining({ week: 5 }));
    expect(body.characters[0]).not.toHaveProperty('total');
    expect(body.characters).toHaveLength(166);
    expect(body.characters.map((item: { characterId: number }) => item.characterId)).toEqual(
      [...body.characters.map((item: { characterId: number }) => item.characterId)].sort((a, b) => a - b),
    );
  });

  it('rejects query parameters without initializing Redis and strips HEAD bodies', async () => {
    const getRuntimeServices = jest.fn(() => runtime());
    const handlers = createApplauseHandlers({ getRuntimeServices, now: () => NOW });
    const invalid = await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause?x=1'));
    expect(invalid.status).toBe(400);
    expect(getRuntimeServices).not.toHaveBeenCalled();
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

  it('rejects an invalid POST before initializing Redis', async () => {
    const getRuntimeServices = jest.fn(() => runtime());
    const handlers = createApplauseHandlers({ getRuntimeServices, now: () => NOW });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 1, increments: [] }),
    }));
    expect(response.status).toBe(400);
    expect(getRuntimeServices).not.toHaveBeenCalled();
  });

  it('preserves POST order and uses one request-start time for periods and appliedAt', async () => {
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];
    const apply = jest.fn(runtime().repository.apply);
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({ repository: { apply } }),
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

  it('returns the source limiter reset while keeping count writes untouched', async () => {
    const logs: ApplauseFailureLog[] = [];
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: {
          apply: async () => ({ kind: 'source-rate-limited', retryAfterMs: 12_001 }),
        },
      }),
      now: () => NOW,
      random: () => 0,
      logFailure: (record) => logs.push(record),
    });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 1, increments: [{ characterId: character.characterId, delta: 1 }] }),
    }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('13');
    expect(logs).toEqual([expect.objectContaining({ stage: 'write-limit', errorCode: 'RATE_LIMITED' })]);
  });

  it('preserves a two-bucket 24h source reset up to the 48h write limit', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: {
          apply: async () => ({
            kind: 'source-rate-limited',
            retryAfterMs: 172_800_999,
          }),
        },
      }),
      now: () => NOW,
    });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        schemaVersion: 1,
        increments: [{ characterId: character.characterId, delta: 1 }],
      }),
    }));

    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('172800');
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      error: expect.objectContaining({ retryAfterSeconds: 172_800 }),
    }));
  });

  it('maps a global write fuse denial to fail-closed 503', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => runtime({
        repository: { apply: async () => ({ kind: 'global-rate-limited', retryAfterMs: 10_000 }) },
      }),
      now: () => NOW,
    });
    const response = await handlers.post(new Request('https://example.test/api/v1/characters/applause', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schemaVersion: 1, increments: [{ characterId: character.characterId, delta: 1 }] }),
    }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('60');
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

  it('deduplicates repeated service failures without suppressing responses', async () => {
    const logs: ApplauseFailureLog[] = [];
    let nowMono = 0;
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => { throw new Error('private upstream detail'); },
      logFailure: (record) => logs.push(record),
      monotonicNow: () => nowMono,
    });
    const request = () => new Request('https://example.test/api/v1/characters/applause');

    expect((await handlers.bulkGet(request())).status).toBe(503);
    expect((await handlers.bulkGet(request())).status).toBe(503);
    expect(logs).toHaveLength(1);
    expect(JSON.stringify(logs)).not.toContain('private upstream detail');

    nowMono = 30_000;
    expect((await handlers.bulkGet(request())).status).toBe(503);
    expect(logs).toHaveLength(2);
  });

  it('normalizes arbitrary methods before structured logging', async () => {
    const logs: ApplauseFailureLog[] = [];
    const handlers = createApplauseHandlers({
      getRuntimeServices: () => { throw new Error('private upstream detail'); },
      logFailure: (record) => logs.push(record),
    });

    await handlers.bulkGet(new Request('https://example.test/api/v1/characters/applause', {
      method: 'CUSTOM-METHOD',
    }));
    expect(logs).toEqual([expect.objectContaining({ method: 'OTHER' })]);
  });

  it('returns exact resource Allow headers for application 405 responses', async () => {
    const bulk = applauseMethodNotAllowed('bulk', 'OPTIONS');
    const single = applauseMethodNotAllowed('single', 'POST');
    expect(bulk.headers.get('Allow')).toBe('GET, HEAD, POST');
    expect(single.headers.get('Allow')).toBe('GET, HEAD');
    expect(bulk.headers.get('Cache-Control')).toBe('no-store');
  });
});
