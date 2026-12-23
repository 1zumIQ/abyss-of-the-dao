import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import type { ApplauseClientEnvironment } from './client-store-contract';
import { ApplauseStore } from './client-store';
import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  APPLAUSE_SCHEMA_VERSION,
  applausePostRequestCodec,
  applausePostResponseCodec,
  encodeApplauseErrorResponse,
} from '@daoyuan/applause/protocol';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
} from '@daoyuan/content/character/registry';
import {
  APPLAUSE_MAX_BATCH_CHARACTERS,
  APPLAUSE_MAX_BATCH_DELTA,
  getApplausePeriodEndMs,
  getBeijingPeriods,
} from '@daoyuan/applause/domain';
import { APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION, APPLAUSE_QUOTA_STORAGE_KEY } from './quota';
import { APPLAUSE_AUTH_REQUIRED_EVENT } from './auth-events';

const clocks: TestRunner[] = [];

beforeEach(() => {
  // Requests that fail here leave their local console line; one test reads it.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  window.sessionStorage.clear();
});

afterEach(async () => {
  for (const clock of clocks.splice(0)) await clock.dispose();
  vi.unstubAllGlobals();
});

/**
 * A store's world on a virtual clock: the runner's monotonic clock drives
 * the timers, and the wall clock follows it from a settable start, so a test
 * can move wall time apart from the timers as a skewed machine would.
 */
class FakeClientEnvironment {
  private readonly clock = makeTestRunner();
  private wallStart = Date.parse('2026-07-10T12:00:00.000Z');
  readonly fetchMock = vi.fn<typeof fetch>();

  constructor() {
    clocks.push(this.clock);
  }

  get mono(): number { return Number(this.clock.runner.runSync(Clock.monotonicTimeNanos)) / 1_000_000; }
  get wall(): number { return this.wallStart + this.mono; }
  set wall(value: number) { this.wallStart = value - this.mono; }

  readonly value: ApplauseClientEnvironment = {
    fetch: this.fetchMock,
    runner: this.clock.runner,
    wallNow: () => this.wall,
  };

  /**
   * Moves the clock, then settles what that set off: one turn for the store's
   * Promise continuations, past what the clock's own wake-ups wait for, and
   * one microsecond for a timer that work armed for "now", which waits that
   * long as the platform timer it replaces waits for the next task.
   */
  async advance(ms: number): Promise<void> {
    await this.clock.advance(ms);
    await this.clock.advance(0);
    await this.clock.advance('1 micro');
  }

  flush(): Promise<void> { return this.advance(0); }

  /** Runs `task` once `ms` of virtual time has passed, like a slow server; the result cancels it. */
  later(ms: number, task: () => void): () => void {
    const fiber = this.clock.runner.runFork(Effect.sleep(ms).pipe(Effect.andThen(Effect.sync(task))));
    return () => { fiber.interruptUnsafe(); };
  }
}

const TEST_AUTH_SESSION_KEY = 'test_auth_session_key_1234';

function authenticatedStore(env: ApplauseClientEnvironment): ApplauseStore {
  const store = new ApplauseStore(env);
  store.bindAuthSession(TEST_AUTH_SESSION_KEY);
  return store;
}

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function decodePostedIncrements(body: BodyInit | null | undefined) {
  return applausePostRequestCodec.decode(JSON.parse(String(body)) as unknown).data.increments;
}

class FakeBroadcastHub {
  private readonly channels = new Set<EventTarget>();

  create() {
    const channel = new EventTarget();
    this.channels.add(channel);
    return Object.assign(channel, {
      postMessage: (data: unknown) => {
        for (const receiver of this.channels) {
          if (receiver !== channel) receiver.dispatchEvent(new MessageEvent('message', { data }));
        }
      },
      close: () => this.channels.delete(channel),
    });
  }
}

const QUOTA_PATH = '/api/v1/characters/applause/quota';

function isQuotaRequest(input: RequestInfo | URL): boolean {
  return String(input).startsWith(QUOTA_PATH);
}

function quotaRequestCharacterId(input: RequestInfo | URL): number | undefined {
  const raw = new URL(String(input), 'https://example.test').searchParams.get('characterId');
  if (!raw) return undefined;
  const characterId = Number(raw);
  return Number.isSafeInteger(characterId) ? characterId : undefined;
}

function quotaResponse(
  wallNowMs: number,
  remaining: number,
  characterId?: number,
  characterRemaining = 80,
): Response {
  const date = new Date(wallNowMs).toUTCString();
  const dateMs = Date.parse(date);
  const day = getBeijingPeriods(new Date(dateMs)).day;
  const resetAt = getApplausePeriodEndMs('day', day);
  if (resetAt === null) throw new Error('Expected quota day reset');
  const resetSeconds = Math.ceil((resetAt - dateMs) / 1000);
  return new Response(null, {
    status: 204,
    headers: {
      Date: date,
      RateLimit: [
        `"applause-day";r=${remaining};t=${resetSeconds}`,
        ...(characterId === undefined ? [] : [
          `"applause-character-day";id=${characterId};r=${characterRemaining};t=${resetSeconds}`,
        ]),
      ].join(', '),
      'Cache-Control': 'private, no-store',
    },
  });
}

function quotaResponseForRequest(
  input: RequestInfo | URL,
  wallNowMs: number,
  remaining: number,
  characterRemaining = 80,
): Response {
  return quotaResponse(
    wallNowMs,
    remaining,
    quotaRequestCharacterId(input),
    characterRemaining,
  );
}

function postResponse(
  wallNowMs: number,
  increments: Array<{ characterId: number; delta: number }>,
  remaining: number,
  week: number,
  characterRemaining = 80,
): Response {
  const appliedAt = new Date(wallNowMs).toISOString();
  const quota = quotaResponse(
    wallNowMs,
    remaining,
    increments[0]?.characterId,
    characterRemaining,
  );
  return jsonResponse(applausePostResponseCodec.encode({
    appliedAt,
    timezone: 'Asia/Shanghai',
    periods: getBeijingPeriods(new Date(appliedAt)),
    applied: increments.map((increment) => ({
      ...increment,
      counts: { day: week, week, month: week, year: week, total: week },
    })),
  }), 200, {
    Date: quota.headers.get('Date')!,
    RateLimit: quota.headers.get('RateLimit')!,
  });
}

function rankingBody(
  week = 10,
  asOf = '2026-07-10T12:00:00.000Z',
  total = 1_000,
) {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    data: {
      asOf,
      timezone: 'Asia/Shanghai',
      periods: getBeijingPeriods(new Date(asOf)),
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
        characterId: character.characterId,
        counts: {
          day: index === 0 ? 1 : 0,
          week: index === 0 ? week : 0,
          month: index === 0 ? 3 : 0,
          year: index === 0 ? 4 : 0,
          total: index === 0 ? total : 0,
        },
      })),
    },
  };
}

function weeklyBody(week = 10, asOf = '2026-07-10T12:00:00.000Z') {
  return {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    data: {
      asOf,
      timezone: 'Asia/Shanghai',
      periods: { week: getBeijingPeriods(new Date(asOf)).week },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
        characterId: character.characterId,
        week: index === 0 ? week : 0,
      })),
    },
  };
}

function weeklyResponse(
  week = 10,
  asOf = '2026-07-10T12:00:00.000Z',
): Response {
  const body = weeklyBody(week, asOf);
  return jsonResponse(body, 200);
}

/** A successful POST body without RateLimit headers, so it carries no quota authority. */
function appliedResponse(
  appliedAt: string,
  applied: Array<{ characterId: number; delta: number; counts: Record<'day' | 'week' | 'month' | 'year' | 'total', number> }>,
): Response {
  return jsonResponse({
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    data: { appliedAt, timezone: 'Asia/Shanghai', periods: getBeijingPeriods(new Date(appliedAt)), applied },
  });
}

function uniformCounts(count: number) {
  return { day: count, week: count, month: count, year: count, total: count };
}

function recordFailures(store: ApplauseStore): unknown[] {
  const failures: unknown[] = [];
  store.subscribeActionFailures((failure) => failures.push(failure));
  return failures;
}

function postsOf(env: FakeClientEnvironment) {
  return env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
}

/** Serves quota and weekly reads, answers POSTs with `post`, and loads the weekly ranking. */
async function weeklyStoreWithPost(env: FakeClientEnvironment, post: () => Response | Promise<Response>) {
  env.fetchMock.mockImplementation(async (input, init) => {
    if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
    if (init?.method === 'POST') return post();
    return jsonResponse(weeklyBody());
  });
  const store = authenticatedStore(env.value);
  await store.ensureWeeklyRanking();
  return { store, failures: recordFailures(store) };
}

function installSuccessfulApi(env: FakeClientEnvironment, initialWeek = 10) {
  let week = initialWeek;
  env.fetchMock.mockImplementation(async (input, init) => {
    if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
    if ((init?.method ?? 'GET') === 'POST') {
      const increments = decodePostedIncrements(init?.body);
      const appliedAt = new Date(env.wall).toISOString();
      const periods = getBeijingPeriods(new Date(appliedAt));
      const quota = quotaResponse(
        env.wall,
        200,
        increments[0]?.characterId,
        80,
      );
      return jsonResponse(applausePostResponseCodec.encode({
        appliedAt,
        timezone: 'Asia/Shanghai',
        periods,
        applied: increments.map((increment) => {
          week += increment.delta;
          return {
            ...increment,
            counts: { day: week, week, month: week, year: week, total: 1_000 + week },
          };
        }),
      }), 200, {
        Date: quota.headers.get('Date')!,
        RateLimit: quota.headers.get('RateLimit')!,
      });
    }
    if (String(input) === '/api/v1/characters/applause/rankings/weekly') {
      return jsonResponse(weeklyBody(week, new Date(env.wall).toISOString()));
    }
    return jsonResponse(rankingBody(week, new Date(env.wall).toISOString(), 1_000 + week));
  });
}

describe('ApplauseStore', () => {
  it('names a refused, an undecodable and a lost request on the console, and raises a bug', async () => {
    const env = new FakeClientEnvironment();
    const store = new ApplauseStore(env.value);
    const warned = () => vi.mocked(console.warn).mock.calls.map(([, facts]) => facts as unknown);
    const bug = new TypeError('broken header');
    const broken = jsonResponse({});
    Object.defineProperty(broken, 'status', { get: () => { throw bug; } });
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);

    env.fetchMock.mockResolvedValueOnce(jsonResponse(encodeApplauseErrorResponse('SERVICE_UNAVAILABLE', 60), 503, {
      'cf-ray': '8f0123456789abcd-NRT',
    }));
    await store.ensureRankings();
    await env.advance(60_000);
    env.fetchMock.mockResolvedValueOnce(jsonResponse({ schemaVersion: 99 }));
    await store.ensureRankings();
    env.fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await store.ensureRankings();
    env.fetchMock.mockResolvedValueOnce(broken);
    await store.ensureRankings();
    await env.flush();

    expect(warned()).toEqual([
      { stage: 'response', status: 503, reason: 'http-status', code: 'SERVICE_UNAVAILABLE', requestId: '8f0123456789abcd-NRT' },
      { stage: 'response', status: 200, reason: 'response-incompatible', requestId: null },
      { stage: 'request' },
    ]);
    expect(reported).toHaveBeenCalledExactlyOnceWith(bug);
  });


  it.each([
    ['weekly', 'weeklyRankingsFailed'],
    ['full', 'rankingsFailed'],
  ] as const)('describes a failed %s ranking request as a ranking read failure', async (
    ranking,
    messageKey,
  ) => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockResolvedValue(new Response('unavailable', { status: 503 }));
    const store = authenticatedStore(env.value);

    if (ranking === 'weekly') await store.ensureWeeklyRanking();
    else await store.ensureRankings();

    expect(store.getGlobalSnapshot().notice?.messageKey).toBe(messageKey);
  });

  it('shows an immediate optimistic increment and flushes after 1s', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await store.ensureWeeklyRanking();
    expect(store.getCharacterSnapshot(character.characterId).displayWeek).toBe(10);

    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 11,
      optimisticDelta: 1,
    });
    await env.advance(999);
    expect(postsOf(env)).toHaveLength(0);
    await env.advance(1);
    expect(postsOf(env)).toHaveLength(1);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      displayWeek: 11,
      optimisticDelta: 0,
    });
  });

  it.each(['quota-first', 'weekly-first'] as const)(
    'publishes weekly authority when exhausted quota settles the optimistic click (%s)',
    async (settlementOrder) => {
      const env = new FakeClientEnvironment();
      const character = ACTIVE_APPLAUSE_CHARACTERS[0];
      let resolveQuota: ((response: Response) => void) | undefined;
      let resolveWeekly: ((response: Response) => void) | undefined;
      env.fetchMock.mockImplementation(async (input, init) => {
        if (isQuotaRequest(input)) {
          return new Promise<Response>((resolve) => { resolveQuota = resolve; });
        }
        if (init?.method === 'POST') throw new Error('Exhausted quota must not post');
        return new Promise<Response>((resolve) => { resolveWeekly = resolve; });
      });
      const store = authenticatedStore(env.value);
      const weeklyRequest = store.ensureWeeklyRanking();

      expect(store.applaud(character.characterId)).toBe(true);
      expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
        confirmedWeek: undefined,
        optimisticDelta: 1,
      });

      if (settlementOrder === 'quota-first') {
        resolveQuota?.(quotaResponse(env.wall, 0, character.characterId, 0));
        await env.flush();
        expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
          confirmedWeek: undefined,
          optimisticDelta: 0,
          quotaExhausted: true,
        });
        resolveWeekly?.(weeklyResponse(150, new Date(env.wall).toISOString()));
        await weeklyRequest;
      } else {
        resolveWeekly?.(weeklyResponse(150, new Date(env.wall).toISOString()));
        await weeklyRequest;
        expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
          confirmedWeek: undefined,
          optimisticDelta: 1,
          readState: 'ready',
        });
        resolveQuota?.(quotaResponse(env.wall, 0, character.characterId, 0));
        await env.flush();
      }

      expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready' });
      expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
        confirmedWeek: 150,
        displayWeek: 150,
        optimisticDelta: 0,
        readState: 'ready',
      });
      expect(postsOf(env)).toHaveLength(0);
    },
  );

  it('coalesces clicks spaced below the 1s idle window', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await store.ensureWeeklyRanking();

    store.applaud(character.characterId);
    await env.advance(800);
    store.applaud(character.characterId);
    await env.advance(800);
    store.applaud(character.characterId);
    await env.advance(999);
    expect(postsOf(env)).toHaveLength(0);
    await env.advance(1);
    expect(postsOf(env)).toHaveLength(1);
    expect(JSON.parse(String(postsOf(env)[0][1]?.body))).toEqual({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: { increments: [{ characterId: character.characterId, delta: 3 }] },
    });
  });

  it('keeps ordinary short-click batches cross-character', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = authenticatedStore(env.value);
    const first = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];

    expect(store.applaud(first.characterId)).toBe(true);
    expect(store.applaud(second.characterId)).toBe(true);
    await env.advance(1_000);

    const posts = postsOf(env);
    expect(posts).toHaveLength(1);
    expect(decodePostedIncrements(posts[0][1]?.body)).toEqual([
      { characterId: first.characterId, delta: 1 },
      { characterId: second.characterId, delta: 1 },
    ]);
  });

  it('sends a full batch at the domain character cap and leaves later characters for the next one', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = authenticatedStore(env.value);
    const characters = ACTIVE_APPLAUSE_CHARACTERS.slice(0, APPLAUSE_MAX_BATCH_CHARACTERS + 1);

    for (const character of characters.slice(0, -1)) expect(store.applaud(character.characterId)).toBe(true);
    expect(postsOf(env)).toHaveLength(1);
    expect(store.applaud(characters.at(-1)!.characterId)).toBe(true);
    await env.advance(1_000);

    expect(postsOf(env)).toHaveLength(2);
    expect(decodePostedIncrements(postsOf(env)[0][1]?.body)).toHaveLength(APPLAUSE_MAX_BATCH_CHARACTERS);
    expect(decodePostedIncrements(postsOf(env)[1][1]?.body)).toEqual([
      { characterId: characters.at(-1)!.characterId, delta: 1 },
    ]);
  });

  it('sends a batch as soon as its increments reach the domain delta cap', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = authenticatedStore(env.value);
    const [first, second] = ACTIVE_APPLAUSE_CHARACTERS;
    const firstDelta = APPLAUSE_MAX_BATCH_DELTA / 2;

    for (let index = 0; index < firstDelta; index += 1) store.applaud(first.characterId);
    for (let index = 1; index < APPLAUSE_MAX_BATCH_DELTA - firstDelta; index += 1) store.applaud(second.characterId);
    expect(postsOf(env)).toHaveLength(0);
    store.applaud(second.characterId);

    expect(postsOf(env)).toHaveLength(1);
    expect(decodePostedIncrements(postsOf(env)[0][1]?.body)).toEqual([
      { characterId: first.characterId, delta: firstDelta },
      { characterId: second.characterId, delta: APPLAUSE_MAX_BATCH_DELTA - firstDelta },
    ].sort((a, b) => a.characterId - b.characterId));
  });

  it('holds long-press optimism behind quota, trims it, and flushes only the retained amount', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let resolveQuota: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) {
        return new Promise<Response>((resolve) => { resolveQuota = resolve; });
      }
      if (init?.method === 'POST') {
        return postResponse(env.wall, decodePostedIncrements(init.body), 150, 50, 0);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);
    const quotaRequest = store.prefetchQuota(character.characterId);
    const session = store.beginLongPress(character.characterId, true);
    if (!session) throw new Error('Expected a long-press session');

    expect(store.addLongPress(session.id, 80)).toMatchObject({
      accepted: 80,
      generated: 80,
      limit: 80,
    });
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(80);
    expect(postsOf(env)).toHaveLength(0);

    resolveQuota?.(quotaResponse(env.wall, 200, character.characterId, 50));
    await quotaRequest;
    expect(store.shrinkLongPressLimit(session.id)).toMatchObject({
      generated: 50,
      limit: 50,
    });
    store.endLongPress(session.id);
    await env.flush();

    const post = env.fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(decodePostedIncrements(post?.[1]?.body)).toEqual([
      { characterId: character.characterId, delta: 50 },
    ]);
  });

  it('flushes a complete long press as one single-character batch of 80', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const store = authenticatedStore(env.value);
    const session = store.beginLongPress(character.characterId, false);
    if (!session) throw new Error('Expected a long-press session');

    expect(store.addLongPress(session.id, 80)?.accepted).toBe(80);
    store.endLongPress(session.id);
    await env.flush();

    const posts = postsOf(env);
    expect(posts).toHaveLength(1);
    expect(posts.map(([, init]) => decodePostedIncrements(init?.body)[0].delta))
      .toEqual([80]);
  });

  it('releases only one fallback batch, then trims the remainder from the POST quota', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let applied = 0;
    env.fetchMock.mockImplementation(async (_input, init) => {
      const increments = decodePostedIncrements(init?.body);
      const total = increments.reduce((sum, increment) => sum + increment.delta, 0);
      applied += total;
      return postResponse(env.wall, increments, 120, applied, 0);
    });
    const store = authenticatedStore(env.value);
    const session = store.beginLongPress(character.characterId, true);
    if (!session) throw new Error('Expected a long-press session');

    store.addLongPress(session.id, 80);
    store.releaseLongPressQuota(session.id, true);
    store.endLongPress(session.id);
    await env.flush();

    const posts = postsOf(env);
    expect(posts.map(([, init]) => decodePostedIncrements(init?.body)[0].delta))
      .toEqual([80]);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 80,
      optimisticDelta: 0,
    });
  });

  it('drops the held fallback remainder when the first success has no quota authority', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      const increments = decodePostedIncrements(init?.body);
      return appliedResponse(new Date(env.wall).toISOString(), increments.map((increment) => ({
        ...increment,
        counts: uniformCounts(80),
      })));
    });
    const store = authenticatedStore(env.value);
    const session = store.beginLongPress(character.characterId, true);
    if (!session) throw new Error('Expected a long-press session');

    store.addLongPress(session.id, 80);
    store.releaseLongPressQuota(session.id, true);
    store.endLongPress(session.id);
    await env.flush();

    const posts = postsOf(env);
    expect(posts).toHaveLength(1);
    expect(decodePostedIncrements(posts[0][1]?.body)[0].delta).toBe(80);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 80,
      optimisticDelta: 0,
    });
  });

  it('forces a continuous-click batch by 3s and keeps at most one POST in flight', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let resolvePost: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(weeklyBody());
      return new Promise<Response>((resolve) => { resolvePost = resolve; });
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    for (let index = 0; index < 7; index += 1) {
      store.applaud(character.characterId);
      await env.advance(400);
    }
    expect(postsOf(env)).toHaveLength(0);
    await env.advance(200);
    expect(postsOf(env)).toHaveLength(1);
    store.applaud(character.characterId);
    await env.advance(3000);
    expect(postsOf(env)).toHaveLength(1);

    const increments = decodePostedIncrements(postsOf(env)[0][1]?.body);
    resolvePost?.(appliedResponse(new Date(env.wall).toISOString(), increments.map((increment) => ({
      ...increment,
      counts: uniformCounts(15),
    }))));
    await env.flush();
    expect(postsOf(env)).toHaveLength(2);
  });

  it('drops a failed batch without retrying and preserves only later pending clicks', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let postAttempts = 0;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(weeklyBody());
      postAttempts += 1;
      if (postAttempts === 1) throw new TypeError('network failed');
      const increments = decodePostedIncrements(init.body);
      return appliedResponse(new Date(env.wall).toISOString(), increments.map((increment) => ({
        ...increment,
        counts: uniformCounts(11),
      })));
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({ displayWeek: 10, optimisticDelta: 0 });
    // A rejected fetch does not prove the server did not count the applause.
    expect(store.getGlobalSnapshot().notice).toMatchObject({
      messageKey: 'applauseUnconfirmed',
    });
    await env.advance(5000);
    expect(postAttempts).toBe(1);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(postAttempts).toBe(2);
  });

  it.each([
    { name: 'a 5xx', response: () => jsonResponse({ error: 'unavailable' }, 502), messageKey: 'applauseUnconfirmed' },
    { name: 'a 200 whose body cannot be read', response: () => new Response('not json', { status: 200 }), messageKey: 'applauseUnconfirmed' },
    { name: 'a 4xx rejection', response: () => jsonResponse({ error: 'invalid' }, 400), messageKey: 'applauseFailed' },
  ] as const)('says applause was not confirmed only when $name leaves it unknown', async ({ response, messageKey }) => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST' ? response() : jsonResponse(weeklyBody())
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();

    store.applaud(character.characterId);
    await env.advance(1000);

    expect(store.getGlobalSnapshot().notice?.messageKey).toBe(messageKey);
  });

  it('reports every failed action even while its repeated notice is deduplicated', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST' ? jsonResponse({ error: 'invalid' }, 400) : jsonResponse(weeklyBody())
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const failures = recordFailures(store);

    store.applaud(character.characterId);
    await env.advance(1000);
    const firstNotice = store.getGlobalSnapshot().notice?.id;
    store.applaud(character.characterId);
    await env.advance(1000);

    expect(store.getGlobalSnapshot().notice?.id).toBe(firstNotice);
    expect(failures).toEqual([
      { messageKey: 'applauseFailed', message: 'Applause failed. Try again.', writes: [{ characterId: character.characterId, sequence: 1 }] },
      { messageKey: 'applauseFailed', message: 'Applause failed. Try again.', writes: [{ characterId: character.characterId, sequence: 2 }] },
    ]);
  });

  it('reports a throwing failure listener once and still tells the other listeners', async () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST' ? jsonResponse({ error: 'invalid' }, 400) : jsonResponse(weeklyBody())
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const listenerFailure = new TypeError('listener failed');
    store.subscribeActionFailures(() => { throw listenerFailure; });
    const failures = recordFailures(store);

    store.applaud(character.characterId);
    await env.advance(1000);
    store.applaud(character.characterId);
    await env.advance(1000);

    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'Applause action failure listener threw',
      cause: listenerFailure,
    }));
    expect(failures).toEqual([
      { messageKey: 'applauseFailed', message: 'Applause failed. Try again.', writes: [{ characterId: character.characterId, sequence: 1 }] },
      { messageKey: 'applauseFailed', message: 'Applause failed. Try again.', writes: [{ characterId: character.characterId, sequence: 2 }] },
    ]);
    expect(store.getGlobalSnapshot().notice?.messageKey).toBe('applauseFailed');
  });

  it('reports the whole rejected batch when one character has exhausted its quota', async () => {
    const env = new FakeClientEnvironment();
    const [exhausted, other] = ACTIVE_APPLAUSE_CHARACTERS;
    const { store, failures } = await weeklyStoreWithPost(env, () => {
      const quota = quotaResponse(env.wall, 50, exhausted.characterId, 0);
      return jsonResponse({ schemaVersion: APPLAUSE_SCHEMA_VERSION, data: { error: { code: 'RATE_LIMITED', message: 'limited' } } }, 429, {
        Date: quota.headers.get('Date')!,
        RateLimit: quota.headers.get('RateLimit')!,
    });
    });

    store.applaud(exhausted.characterId);
    store.applaud(other.characterId);
    await env.advance(1000);

    expect(failures).toEqual([
      expect.objectContaining({ messageKey: 'characterDailyApplauseExhausted', writes: [{ characterId: exhausted.characterId, sequence: 1 }] }),
      // The script applied nothing, so the other character's applause failed too.
      expect.objectContaining({ messageKey: 'applauseFailed', writes: [{ characterId: other.characterId, sequence: 1 }] }),
    ]);
  });

  it('keeps a lost write apart from later applause for the same character', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let failPost: (() => void) | undefined;
    const { store, failures } = await weeklyStoreWithPost(env, () => {
      return new Promise<Response>((_resolve, reject) => {
        failPost = () => reject(new TypeError('Failed to fetch'));
    });
    });

    expect(store.currentWriteSequence()).toBe(1);
    store.applaud(character.characterId);
    await env.advance(1000);
    // The first write is outstanding; new applause joins the next one.
    expect(store.currentWriteSequence()).toBe(2);
    store.applaud(character.characterId);
    failPost!();
    await env.flush();

    expect(failures).toEqual([
      expect.objectContaining({
        messageKey: 'applauseUnconfirmed',
        writes: [{ characterId: character.characterId, sequence: 1 }],
      }),
    ]);
  });

  it('reports held long-press applause a lost write discards', async () => {
    const env = new FakeClientEnvironment();
    const [sent, held] = ACTIVE_APPLAUSE_CHARACTERS;
    let failPost: (() => void) | undefined;
    const { store, failures } = await weeklyStoreWithPost(env, () => {
      return new Promise<Response>((_resolve, reject) => {
        failPost = () => reject(new TypeError('Failed to fetch'));
    });
    });

    store.applaud(sent.characterId);
    await env.advance(1000);
    expect(failPost).toBeDefined();
    // The first write is outstanding, so the long press holds its applause.
    const session = store.beginLongPress(held.characterId, false);
    if (!session) throw new Error('Expected a long-press session');
    store.addLongPress(session.id, 5);
    failPost!();
    await env.flush();

    expect(failures).toEqual([
      expect.objectContaining({
        messageKey: 'applauseUnconfirmed',
        writes: [{ characterId: sent.characterId, sequence: 1 }],
      }),
      expect.objectContaining({
        messageKey: 'applauseFailed',
        writes: [{ characterId: held.characterId, sequence: 2 }],
      }),
    ]);
    expect(store.getCharacterSnapshot(held.characterId).optimisticDelta).toBe(0);
  });

  it('reports applause a rejection discards before it was sent', async () => {
    const env = new FakeClientEnvironment();
    const [sent, waiting] = ACTIVE_APPLAUSE_CHARACTERS;
    let rejectPost: (() => void) | undefined;
    const { store, failures } = await weeklyStoreWithPost(env, () => {
      return new Promise<Response>((resolve) => {
        rejectPost = () => resolve(jsonResponse({ error: 'invalid' }, 400));
    });
    });

    store.applaud(sent.characterId);
    await env.advance(1000);
    expect(rejectPost).toBeDefined();
    // Accepted while the first write is outstanding, so it waits outside that batch.
    store.applaud(waiting.characterId);
    rejectPost!();
    await env.flush();

    expect(failures).toEqual([
      expect.objectContaining({
        messageKey: 'applauseFailed',
        writes: [{ characterId: sent.characterId, sequence: 1 }, { characterId: waiting.characterId, sequence: 2 }],
      }),
    ]);
    expect(store.getCharacterSnapshot(waiting.characterId).optimisticDelta).toBe(0);
  });

  it('clears all optimistic work and disables applause on write 429 without auto-resend', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST'
        ? new Response('rate', { status: 429, headers: { 'Retry-After': '2' } })
        : jsonResponse(weeklyBody())
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 10,
      optimisticDelta: 0,
      writeDisabled: true,
    });
    expect(store.getGlobalSnapshot().notice?.messageKey).toBe('applauseTooFast');
    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(0);
    await env.advance(2000);
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
    expect(postsOf(env)).toHaveLength(1);
  });

  it('applies a successful POST even when a concurrent GET service cooldown advanced the generation', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let resolvePost: ((response: Response) => void) | undefined;
    let rankingCalls = 0;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        return new Promise<Response>((resolve) => { resolvePost = resolve; });
      }
      rankingCalls += 1;
      if (rankingCalls === 1) {
        return jsonResponse(weeklyBody(10));
      }
      return new Response('unavailable', {
        status: 503,
        headers: { 'Retry-After': '12' },
      });
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const failures = recordFailures(store);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);

    // Concurrent ranking read trips service cooldown and bumps networkGeneration
    // while the POST is still in flight.
    await store.ensureRankings();
    const cooldownStartedAt = env.mono;
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(true);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(0);

    const appliedAt = new Date(env.wall).toISOString();
    resolvePost?.(appliedResponse(appliedAt, [{
      characterId: character.characterId,
      delta: 1,
      counts: { day: 11, week: 11, month: 11, year: 11, total: 1_011 },
    }]));
    await env.flush();

    // Write confirmation must win over the read-driven generation invalidation.
    expect(failures).toEqual([]);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      displayWeek: 11,
      optimisticDelta: 0,
    });
    // Service cooldown should honor the shorter Retry-After from the 503.
    expect(store.getGlobalSnapshot().writeDisabledUntilMono).toBe(cooldownStartedAt + 12_000);
  });

  it('reports applause a ranking read cooldown discards or stops tracking', async () => {
    const env = new FakeClientEnvironment();
    const [sent, waiting] = ACTIVE_APPLAUSE_CHARACTERS;
    let failPost: (() => void) | undefined;
    let rankingCalls = 0;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
      if (init?.method === 'POST') {
        return new Promise<Response>((_resolve, reject) => {
          failPost = () => reject(new TypeError('Failed to fetch'));
        });
      }
      rankingCalls += 1;
      if (rankingCalls === 1) return jsonResponse(weeklyBody(10));
      return new Response('unavailable', { status: 503 });
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const failures = recordFailures(store);

    store.applaud(sent.characterId);
    await env.advance(1000);
    expect(failPost).toBeDefined();
    store.applaud(waiting.characterId);
    await store.ensureRankings();

    // The waiting applause is discarded and was never sent.
    expect(failures).toEqual([
      expect.objectContaining({
        messageKey: 'applauseFailed',
        writes: [{ characterId: waiting.characterId, sequence: 2 }],
      }),
    ]);

    // The outstanding write still reports how it settled.
    failPost!();
    await env.flush();
    expect(failures).toEqual([
      expect.objectContaining({ messageKey: 'applauseFailed' }),
      expect.objectContaining({
        messageKey: 'applauseUnconfirmed',
        writes: [{ characterId: sent.characterId, sequence: 1 }],
      }),
    ]);
  });

  it('keeps single-flight network writes: Batch B waits for A after service cooldown', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const postResolvers: Array<(response: Response) => void> = [];
    let rankingCalls = 0;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        return new Promise<Response>((resolve) => { postResolvers.push(resolve); });
      }
      rankingCalls += 1;
      if (rankingCalls === 1) return jsonResponse(weeklyBody(10));
      return new Response('unavailable', {
        status: 503,
        headers: { 'Retry-After': '5' },
      });
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();

    // Batch A network in flight
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(postResolvers).toHaveLength(1);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);

    // Concurrent GET 503 wipes optimistic + bumps generation; A fetch still outstanding.
    await store.ensureRankings();
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      optimisticDelta: 0,
      quotaExhausted: false,
      writeDisabled: true,
    });

    // Cooldown ends; user clicks form Batch B pending — must NOT network-send while A is live.
    await env.advance(5_000);
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
    store.applaud(character.characterId);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(postResolvers).toHaveLength(1);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(2);

    // A 200 merges confirmed counts (generation mismatch → no inFlight steal).
    const appliedAtA = new Date(env.wall).toISOString();
    postResolvers[0]!(appliedResponse(appliedAtA, [{
      characterId: character.characterId,
      delta: 1,
      counts: { day: 11, week: 11, month: 11, year: 11, total: 1_011 },
    }]));
    await env.flush();
    // Drain is scheduled after A settles; fire idle/0 timers so B can seal.
    await env.advance(0);
    // After A settles, drain seals B (single-flight free).
    expect(postResolvers).toHaveLength(2);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      optimisticDelta: 2,
      displayWeek: 13,
    });

    // Batch B success settles its own ownership.
    const appliedAtB = new Date(env.wall).toISOString();
    postResolvers[1]!(appliedResponse(appliedAtB, [{
      characterId: character.characterId,
      delta: 2,
      counts: { day: 13, week: 13, month: 13, year: 13, total: 1_013 },
    }]));
    await env.flush();
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 13,
      optimisticDelta: 0,
      displayWeek: 13,
    });
  });

  it('honors two-bucket write cooldowns while retaining the 24h read cooldown cap', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const writeEnv = new FakeClientEnvironment();
    writeEnv.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST'
        ? new Response('rate', { status: 429, headers: { 'Retry-After': '200000' } })
        : jsonResponse(weeklyBody())
    ));
    const writeStore = authenticatedStore(writeEnv.value);
    await writeStore.ensureWeeklyRanking();
    writeStore.applaud(character.characterId);
    await writeEnv.advance(1_000);

    expect(writeStore.getGlobalSnapshot().writeDisabledUntilMono).toBe(172_801_000);

    const readEnv = new FakeClientEnvironment();
    readEnv.fetchMock.mockResolvedValue(new Response('rate', {
      status: 429,
      headers: { 'Retry-After': '200000' },
    }));
    const readStore = authenticatedStore(readEnv.value);
    await readStore.ensureWeeklyRanking();

    expect(readStore.getGlobalSnapshot().readDisabledUntilMono).toBe(86_400_000);
    expect(readStore.getGlobalSnapshot().writeDisabled).toBe(false);
  });

  it('keeps POST available when a GET is rate limited', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return new Response('rate', { status: 429 });
      const increments = decodePostedIncrements(init.body);
      return appliedResponse(new Date(env.wall).toISOString(), increments.map((increment) => ({
        ...increment,
        counts: uniformCounts(1),
      })));
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(env.fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true);
  });

  it('discards an ended day snapshot while retaining longer periods and total', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-10T16:00:01.000Z');
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockResolvedValue(jsonResponse(
      rankingBody(2, '2026-07-10T15:59:59.000Z', 10),
      200,
      { Age: '2' },
    ));
    const store = authenticatedStore(env.value);
    await store.ensureRankings();
    const snapshot = store.getCharacterSnapshot(character.characterId);
    expect(snapshot.periods.day).toBeUndefined();
    expect(snapshot.periods.week?.value).toBe(2);
    expect(snapshot.periods.month?.value).toBe(3);
    expect(snapshot.periods.year?.value).toBe(4);
    expect(snapshot.statsTotal?.value).toBe(10);
  });

  it('deduplicates concurrent weekly reads and reuses the same-week snapshot beyond its server deadline', async () => {
    const env = new FakeClientEnvironment();
    let resolveWeekly: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async () => new Promise<Response>((resolve) => { resolveWeekly = resolve; }));
    const store = authenticatedStore(env.value);
    const firstRead = store.ensureWeeklyRanking();
    const secondRead = store.ensureWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    resolveWeekly?.(jsonResponse(weeklyBody(5, new Date(env.wall).toISOString()), 200, { Age: '8' }));
    await Promise.all([firstRead, secondRead]);
    await env.advance(2_999);
    await store.ensureWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS);
    await store.ensureWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    void store.refreshWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries a weekly read invalidated by auth binding while Gallery remains mounted', async () => {
    const env = new FakeClientEnvironment();
    const resolvers: Array<(response: Response) => void> = [];
    env.fetchMock.mockImplementation(async () => new Promise<Response>((resolve) => {
      resolvers.push(resolve);
    }));
    const store = new ApplauseStore(env.value);
    const releaseWeeklyConsumer = store.registerWeeklyConsumer();

    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    store.bindAuthSession(TEST_AUTH_SESSION_KEY);
    resolvers[0]?.(jsonResponse(weeklyBody(5, new Date(env.wall).toISOString())));
    await env.flush();

    expect(env.fetchMock).toHaveBeenCalledTimes(2);
    resolvers[1]?.(jsonResponse(weeklyBody(5, new Date(env.wall).toISOString())));
    await env.flush();

    expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready', refreshing: false });
    releaseWeeklyConsumer();
  });

  it.each([
    ['5', '3'],
    ['not-an-integer', '1'],
    ['200', '99'],
  ] as const)('accepts origin age %s and CDN age %s within the budget without implicit refresh', async (originAge, cdnAge) => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockResolvedValue(jsonResponse(
      weeklyBody(5, new Date(env.wall).toISOString()), 200,
      { Age: cdnAge, [APPLAUSE_ORIGIN_AGE_HEADER]: originAge },
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    expect(store.getWeeklyRankingSnapshot().state).toBe('ready');
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await store.ensureWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    void store.refreshWeeklyRanking();
    expect(env.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects a read whose origin and CDN ages together spend the freshness budget', async () => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockResolvedValue(jsonResponse(
      weeklyBody(5, new Date(env.wall).toISOString()), 200,
      { Age: '100', [APPLAUSE_ORIGIN_AGE_HEADER]: '200' },
    ));
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    expect(store.getWeeklyRankingSnapshot()).toEqual({ state: 'failed', refreshing: false });
  });

  it.each(['weekly', 'full'] as const)('accepts %s asOf inside the response Date second despite clock skew', async (scope) => {
    const env = new FakeClientEnvironment();
    const asOf = new Date(env.wall + 121).toISOString();
    env.fetchMock.mockResolvedValue(jsonResponse(
      scope === 'weekly' ? weeklyBody(5, asOf) : rankingBody(5, asOf),
      200, { Date: new Date(env.wall).toUTCString() },
    ));
    const store = authenticatedStore(env.value);
    if (scope === 'weekly') await store.ensureWeeklyRanking();
    else await store.ensureRankings();
    const snapshot = scope === 'weekly' ? store.getWeeklyRankingSnapshot() : store.getRankingSnapshot();
    expect(snapshot).toMatchObject({ state: 'ready', authorityAtMs: env.wall + 121 });
  });

  describe.each(['weekly', 'full'] as const)('%s ranking authority', (scope) => {
    it.each([
      ['an asOf beyond the response Date second', 1_000, '0', '0'],
      ['an exhausted 300s shared-cache age', 0, '295', '5'],
      ['an over-budget 301s shared-cache age', 0, '295', '6'],
    ] as const)('rejects %s before publishing authority', async (_name, offset, originAge, cdnAge) => {
      const env = new FakeClientEnvironment();
      const characterId = ACTIVE_APPLAUSE_CHARACTERS[0].characterId;
      const asOf = new Date(env.wall + offset).toISOString();
      env.fetchMock.mockResolvedValue(jsonResponse(
        scope === 'weekly' ? weeklyBody(5, asOf) : rankingBody(5, asOf),
        200, { Age: cdnAge, Date: new Date(env.wall).toUTCString(), [APPLAUSE_ORIGIN_AGE_HEADER]: originAge },
      ));
      const store = authenticatedStore(env.value);
      if (scope === 'weekly') await store.ensureWeeklyRanking();
      else await store.ensureRankings();
      const snapshot = scope === 'weekly' ? store.getWeeklyRankingSnapshot() : store.getRankingSnapshot();
      expect(snapshot).toEqual({ state: 'failed', refreshing: false });
      if (scope === 'full') expect(store.getWeeklyRankingSnapshot()).toEqual({ state: 'idle', refreshing: false });
      expect(store.getCharacterSnapshot(characterId)).toMatchObject(scope === 'weekly'
        ? { confirmedWeek: undefined, readState: 'failed' }
        : { confirmedWeek: undefined, statsTotal: undefined, periods: {}, readState: 'idle' });
    });
  });

  it('keeps the full five-dimension request lazy and deduplicates its first explicit read', async () => {
    const env = new FakeClientEnvironment();
    let resolveRankings: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith('/rankings/weekly')) return jsonResponse(weeklyBody());
      return new Promise<Response>((resolve) => { resolveRankings = resolve; });
    });
    const store = authenticatedStore(env.value);
    const cleanup = store.registerWeeklyConsumer();
    await env.flush();

    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    expect(String(env.fetchMock.mock.calls[0][0]).endsWith('/rankings/weekly')).toBe(true);
    expect(store.getRankingSnapshot()).toEqual({ state: 'idle', refreshing: false });

    const first = store.ensureRankings();
    const second = store.ensureRankings();
    expect(env.fetchMock).toHaveBeenCalledTimes(2);
    resolveRankings?.(jsonResponse(rankingBody()));
    await Promise.all([first, second]);

    expect(store.getRankingSnapshot()).toMatchObject({ state: 'ready', refreshing: false });
    cleanup();
  });

  it('projects a newer full week into weekly rankings and retains unknown full competitors', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-10T12:00:02.000Z');
    const futureId = 999_999;
    const full = rankingBody(10, '2026-07-10T12:00:01.000Z');
    full.data.characters[0] = {
      ...full.data.characters[0],
      counts: { ...full.data.characters[0].counts, week: 10 },
    };
    full.data.characters.push({
      characterId: futureId,
      counts: uniformCounts(20),
    });
    env.fetchMock.mockImplementation(async (input) => (
      String(input).endsWith('/rankings/weekly')
        ? jsonResponse(weeklyBody(10))
        : jsonResponse(full)
    ));
    const store = authenticatedStore(env.value);

    await store.ensureWeeklyRanking();
    const weeklyBefore = store.getWeeklyRankingSnapshot();
    await store.ensureRankings();

    const weeklyAfter = store.getWeeklyRankingSnapshot();
    expect(weeklyAfter).not.toBe(weeklyBefore);
    expect(weeklyAfter.counts?.get(futureId)).toBe(20);
    expect(weeklyAfter.rankings?.get(futureId)).toMatchObject({ rank: 1 });
    expect(store.getRankingSnapshot().counts?.has(futureId)).toBe(true);
    expect(store.getRankingSnapshot().rankings?.total.get(futureId)).toMatchObject({ rank: 2 });
  });

  it('uses an older full snapshot for five dimensions without regressing a newer weekly snapshot', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-10T12:00:03.000Z');
    const weeklyAsOf = '2026-07-10T12:00:02.000Z';
    const fullAsOf = '2026-07-10T12:00:01.000Z';
    env.fetchMock.mockImplementation(async (input) => (
      String(input).endsWith('/rankings/weekly')
        ? jsonResponse(weeklyBody(30, weeklyAsOf))
        : jsonResponse(rankingBody(10, fullAsOf, 2_000))
    ));
    const store = authenticatedStore(env.value);
    const characterId = ACTIVE_APPLAUSE_CHARACTERS[0].characterId;

    await store.ensureWeeklyRanking();
    const weeklyBefore = store.getWeeklyRankingSnapshot();
    await store.ensureRankings();

    expect(store.getRankingSnapshot()).toMatchObject({
      state: 'ready',
      authorityAtMs: Date.parse(fullAsOf),
    });
    expect(store.getRankingSnapshot().counts?.get(characterId)?.total).toBe(2_000);
    expect(store.getWeeklyRankingSnapshot()).toBe(weeklyBefore);
    expect(store.getWeeklyRankingSnapshot()).toMatchObject({
      authorityAtMs: Date.parse(weeklyAsOf),
    });
    expect(store.getWeeklyRankingSnapshot().counts?.get(characterId)).toBe(30);
    expect(store.getCharacterSnapshot(characterId).confirmedWeek).toBe(30);
  });

  it('patches weekly and full ranking snapshots after POST when ready baselines exist', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const second = ACTIVE_APPLAUSE_CHARACTERS[1];

    await store.ensureWeeklyRanking();
    await store.ensureRankings();
    const weeklyRankingBefore = store.getWeeklyRankingSnapshot();
    const rankingBefore = store.getRankingSnapshot();
    const boundaryBefore = weeklyRankingBefore.boundaryDeadlineMono;
    expect(weeklyRankingBefore.rankings?.get(character.characterId)).toMatchObject({
      count: 10,
      rank: 1,
      badgeTier: 'rank-1',
    });
    expect(weeklyRankingBefore.rankings?.get(second.characterId)).toMatchObject({ count: 0 });

    store.applaud(character.characterId);
    await env.advance(1_000);

    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      statsTotal: { value: 1_011 },
    });

    const weeklyAfter = store.getWeeklyRankingSnapshot();
    expect(weeklyAfter).not.toBe(weeklyRankingBefore);
    expect(weeklyAfter.counts?.get(character.characterId)).toBe(11);
    expect(weeklyAfter.counts?.get(second.characterId)).toBe(0);
    expect(weeklyAfter.rankings?.get(character.characterId)).toMatchObject({
      count: 11,
      rank: 1,
      badgeTier: 'rank-1',
    });
    expect(weeklyAfter.boundaryDeadlineMono).toBe(boundaryBefore);
    expect(weeklyAfter.authorityAtMs).toBeGreaterThanOrEqual(weeklyRankingBefore.authorityAtMs!);

    const rankingAfter = store.getRankingSnapshot();
    expect(rankingAfter).not.toBe(rankingBefore);
    expect(rankingAfter.counts?.get(character.characterId)).toMatchObject({
      week: 11,
      total: 1_011,
    });
    expect(rankingAfter.rankings?.week.get(character.characterId)).toMatchObject({
      count: 11,
      rank: 1,
    });
  });

  it('retains a valid full snapshot while a stale refresh fails', async () => {
    const env = new FakeClientEnvironment();
    let requestCount = 0;
    env.fetchMock.mockImplementation(async () => {
      requestCount += 1;
      return requestCount === 1
        ? jsonResponse(rankingBody())
        : new Response('unavailable', { status: 502 });
    });
    const store = authenticatedStore(env.value);

    await store.ensureRankings();
    const counts = store.getRankingSnapshot().counts;
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await store.ensureRankings();

    expect(store.getRankingSnapshot()).toMatchObject({ state: 'ready', refreshing: false });
    expect(store.getRankingSnapshot().counts).toBe(counts);
  });

  it('patches only the weekly ranking when full rankings were never loaded', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];

    await store.ensureWeeklyRanking();
    const rankingBefore = store.getWeeklyRankingSnapshot();
    expect(rankingBefore).toMatchObject({ state: 'ready', weekId: '2026-W28' });
    expect(rankingBefore.counts?.get(character.characterId)).toBe(10);
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'idle' });

    store.applaud(character.characterId);
    await env.advance(1000);

    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      displayWeek: 11,
    });
    const weeklyAfter = store.getWeeklyRankingSnapshot();
    expect(weeklyAfter).not.toBe(rankingBefore);
    expect(weeklyAfter.counts?.get(character.characterId)).toBe(11);
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'idle' });
  });

  it('does not invent a ranking snapshot when POST succeeds without a ready baseline', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];

    store.applaud(character.characterId);
    await env.advance(1_000);

    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
    });
    expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'idle' });
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'idle' });
  });

  it('does not patch weekly rankings when POST periods.week differs from the local weekId', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        return appliedResponse('2026-07-13T12:00:00.000Z', [{
          characterId: character.characterId,
          delta: 1,
          counts: { day: 1, week: 50, month: 50, year: 50, total: 50 },
        }]);
      }
      return jsonResponse(weeklyBody(10, '2026-07-10T12:00:00.000Z'));
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const weeklyBefore = store.getWeeklyRankingSnapshot();
    expect(weeklyBefore.weekId).toBe('2026-W28');

    store.applaud(character.characterId);
    await env.advance(1_000);

    expect(store.getWeeklyRankingSnapshot()).toBe(weeklyBefore);
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(10);
    expect(store.getCharacterSnapshot(character.characterId).confirmedWeek).toBe(50);
  });

  it('rejects older weekly GET after POST patch and max-merges a newer lower GET', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let phase: 'initial' | 'stale' | 'newer-low' = 'initial';
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        return appliedResponse('2026-07-10T12:00:05.000Z', [{
          characterId: character.characterId,
          delta: 1,
          counts: { day: 20, week: 20, month: 20, year: 20, total: 1_020 },
        }]);
      }
      if (phase === 'stale') {
        return jsonResponse(weeklyBody(12, '2026-07-10T12:00:01.000Z'));
      }
      if (phase === 'newer-low') {
        return jsonResponse(weeklyBody(15, '2026-07-10T12:00:10.000Z'));
      }
      return jsonResponse(weeklyBody(10, '2026-07-10T12:00:00.000Z'));
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    store.applaud(character.characterId);
    await env.advance(1_000);
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(20);
    expect(store.getWeeklyRankingSnapshot().authorityAtMs).toBe(Date.parse('2026-07-10T12:00:05.000Z'));

    phase = 'stale';
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    await store.refreshWeeklyRanking();
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(20);
    expect(store.getWeeklyRankingSnapshot().authorityAtMs).toBe(Date.parse('2026-07-10T12:00:05.000Z'));

    phase = 'newer-low';
    await store.refreshWeeklyRanking();
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(20);
    expect(store.getWeeklyRankingSnapshot().authorityAtMs).toBe(Date.parse('2026-07-10T12:00:10.000Z'));
  });

  it('does not patch rankings from optimistic clicks before POST settles', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await store.ensureWeeklyRanking();
    const weeklyBefore = store.getWeeklyRankingSnapshot();

    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);
    expect(store.getWeeklyRankingSnapshot()).toBe(weeklyBefore);
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(10);
  });

  it('does not refresh a same-week snapshot when the document becomes visible again', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const cleanupLifecycle = store.startLifecycle();
    const cleanupConsumer = store.registerWeeklyConsumer();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    await env.flush();

    const weeklyGetCount = () => env.fetchMock.mock.calls.filter(([input]) => (
      String(input) === '/api/v1/characters/applause/rankings/weekly'
    )).length;

    try {
      await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 4);
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      await env.flush();

      expect(weeklyGetCount()).toBe(1);
      expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready', weekId: '2026-W28' });
    } finally {
      cleanupConsumer();
      cleanupLifecycle();
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });


  it('requests full rankings on each open without polling between opens', async () => {
    const env = new FakeClientEnvironment();
    const authorityAt = new Date(env.wall).toISOString();
    env.fetchMock.mockImplementation(async () => jsonResponse(rankingBody(10, authorityAt)));
    const store = authenticatedStore(env.value);
    await store.ensureRankings();

    const rankingGetCount = () => env.fetchMock.mock.calls.filter(([input]) => (
      String(input) === '/api/v1/characters/applause/rankings'
    )).length;
    expect(rankingGetCount()).toBe(1);

    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 2);
    expect(rankingGetCount()).toBe(1);

    await store.ensureRankings();
    expect(rankingGetCount()).toBe(2);
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 2);
    expect(rankingGetCount()).toBe(2);
  });

  it('only refreshes a same-week snapshot through the explicit weekly refresh entrypoint', async () => {
    const env = new FakeClientEnvironment();
    const authorityAt = new Date(env.wall).toISOString();
    env.fetchMock.mockImplementation(async () => jsonResponse(weeklyBody(10, authorityAt)));
    const store = authenticatedStore(env.value);
    const cleanup = store.registerWeeklyConsumer();
    await env.flush();

    const weeklyGetCount = () => env.fetchMock.mock.calls.filter(([input]) => (
      String(input) === '/api/v1/characters/applause/rankings/weekly'
    )).length;
    expect(weeklyGetCount()).toBe(1);

    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 2);
    expect(weeklyGetCount()).toBe(1);
    await store.refreshWeeklyRanking();
    expect(weeklyGetCount()).toBe(2);
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 2);
    expect(weeklyGetCount()).toBe(2);
    cleanup();
  });

  it('keeps a first cold full-ranking read alive beyond the four-second delivery headroom', async () => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockImplementation((_input, init) => new Promise<Response>((resolve, reject) => {
      const cancel = env.later(APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS + 1_000, () => {
        resolve(jsonResponse(rankingBody(10, new Date(env.wall).toISOString())));
      });
      init?.signal?.addEventListener('abort', () => {
        cancel();
        reject(new DOMException('Aborted', 'AbortError'));
      });
    }));
    const store = authenticatedStore(env.value);
    const request = store.ensureRankings();

    await env.advance(APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS);
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'loading' });
    await env.advance(1_000);
    await request;
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'ready' });
  });

  it('aborts an explicit full-ranking reread inside the four-second delivery headroom', async () => {
    const env = new FakeClientEnvironment();
    const authorityAt = new Date(env.wall).toISOString();
    let rankingCalls = 0;
    let rereadAborted = false;
    env.fetchMock.mockImplementation((_input, init) => {
      rankingCalls += 1;
      if (rankingCalls === 1) return Promise.resolve(jsonResponse(rankingBody(10, authorityAt)));
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          rereadAborted = true;
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    const store = authenticatedStore(env.value);
    await store.ensureRankings();
    const reread = store.ensureRankings();

    expect(rankingCalls).toBe(2);
    await env.advance(APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS - 1);
    expect(rereadAborted).toBe(false);
    await env.advance(1);
    await reread;

    expect(rereadAborted).toBe(true);
    expect(store.getRankingSnapshot()).toMatchObject({ state: 'ready', refreshing: false });
  });

  it('does not turn an explicit full-ranking open into a weekly refresh', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const stopWeekly = store.registerWeeklyConsumer();
    await env.flush();

    await env.advance(5_000);
    await store.ensureRankings();

    const weeklyGetCount = () => env.fetchMock.mock.calls.filter(([input, init]) => (
      String(input) === '/api/v1/characters/applause/rankings/weekly'
      && (init?.method ?? 'GET') === 'GET'
    )).length;
    expect(weeklyGetCount()).toBe(1);

    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS * 4);
    expect(weeklyGetCount()).toBe(1);
    stopWeekly();
  });

  it('does not automatically request an open full ranking across a period boundary', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-10T15:59:55.000Z');
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    await store.ensureRankings();

    const rankingGetCount = () => env.fetchMock.mock.calls.filter(([input, init]) => (
      String(input) === '/api/v1/characters/applause/rankings'
      && (init?.method ?? 'GET') === 'GET'
    )).length;
    expect(rankingGetCount()).toBe(1);

    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS + 1);
    expect(rankingGetCount()).toBe(1);
  });

  it('invalidates the old week and performs one boundary refresh for mounted weekly consumers', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-12T15:59:55.000Z');
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const cleanup = store.registerWeeklyConsumer();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await env.flush();

    expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready', weekId: '2026-W28' });
    expect(store.getCharacterSnapshot(character.characterId).weekId).toBe('2026-W28');

    const weekEnd = store.getWeeklyRankingSnapshot().boundaryDeadlineMono!;
    await env.advance(weekEnd - env.mono);

    expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready', weekId: '2026-W29' });
    expect(store.getCharacterSnapshot(character.characterId).weekId).toBe('2026-W29');
    expect(env.fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') === 'GET')).toHaveLength(2);
    cleanup();
  });

  it('defers the single week-boundary refresh while hidden and runs it on visibility return', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-12T15:59:55.000Z');
    installSuccessfulApi(env, 10);
    const store = authenticatedStore(env.value);
    const cleanupLifecycle = store.startLifecycle();
    const cleanupConsumer = store.registerWeeklyConsumer();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    await env.flush();

    const weeklyGetCount = () => env.fetchMock.mock.calls.filter(([input]) => (
      String(input) === '/api/v1/characters/applause/rankings/weekly'
    )).length;
    const weekEnd = store.getWeeklyRankingSnapshot().boundaryDeadlineMono!;

    try {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      await env.advance(weekEnd - env.mono);

      expect(store.getWeeklyRankingSnapshot()).toEqual({ state: 'idle', refreshing: false });
      expect(weeklyGetCount()).toBe(1);

      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
      await env.flush();

      expect(store.getWeeklyRankingSnapshot()).toMatchObject({ state: 'ready', weekId: '2026-W29' });
      expect(weeklyGetCount()).toBe(2);
    } finally {
      cleanupConsumer();
      cleanupLifecycle();
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });

  it('does not automatically retry when the boundary refresh returns an ended week', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-12T16:00:01.000Z');
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockResolvedValue(jsonResponse(
      weeklyBody(10, '2026-07-12T15:59:59.000Z'),
      200,
      { Age: '2' },
    ));
    const store = authenticatedStore(env.value);
    const cleanupLifecycle = store.startLifecycle();
    const cleanupConsumer = store.registerWeeklyConsumer();
    await env.flush();

    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: undefined,
      readState: 'failed',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    await env.flush();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);

    cleanupConsumer();
    cleanupLifecycle();
  });

  it('actively aborts a foreground POST inside the delivery headroom and never replays it', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(weeklyBody());
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);
    await env.advance(APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 10,
      optimisticDelta: 0,
    });
    await env.advance(APPLAUSE_FULL_CHAIN_FRESH_MS);
    expect(postsOf(env)).toHaveLength(1);
  });

  it('flushes at most one keepalive batch in the same hidden epoch', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(weeklyBody());
      return new Promise<Response>(() => undefined);
    });
    const store = authenticatedStore(env.value);
    await store.ensureWeeklyRanking();
    const cleanup = store.startLifecycle();
    const visibilityDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState');
    try {
      store.applaud(character.characterId);
      store.applaud(character.characterId);
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      const pageHide = new Event('pagehide') as PageTransitionEvent;
      Object.defineProperty(pageHide, 'persisted', { value: false });
      window.dispatchEvent(pageHide);
      await env.flush();

      const posts = postsOf(env);
      expect(posts).toHaveLength(1);
      expect(posts[0][1]?.keepalive).toBe(true);
    } finally {
      cleanup();
      if (visibilityDescriptor) {
        Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
      } else {
        Reflect.deleteProperty(document, 'visibilityState');
      }
    }
  });
});

describe('ApplauseStore daily quota', () => {
  const character = ACTIVE_APPLAUSE_CHARACTERS[0];

  it('publishes an account exhaustion transition even when another character is already exhausted', async () => {
    const env = new FakeClientEnvironment();
    const exhausted = ACTIVE_APPLAUSE_CHARACTERS[0];
    const available = ACTIVE_APPLAUSE_CHARACTERS[1];
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) {
        const requestedCharacterId = quotaRequestCharacterId(input);
        return quotaResponse(
          env.wall,
          1,
          requestedCharacterId,
          requestedCharacterId === exhausted.characterId ? 0 : 80,
        );
      }
      if (init?.method === 'POST') {
        return postResponse(env.wall, decodePostedIncrements(init.body), 0, 1, 79);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    await store.prefetchQuota(exhausted.characterId);
    expect(store.getCharacterSnapshot(exhausted.characterId).quotaExhausted).toBe(true);
    expect(store.getCharacterSnapshot(available.characterId).quotaExhausted).toBe(false);

    const observedAvailability: boolean[] = [];
    const unsubscribe = store.subscribeCharacter(available.characterId, () => {
      observedAvailability.push(
        store.getCharacterSnapshot(available.characterId).quotaExhausted,
      );
    });

    expect(store.applaud(available.characterId)).toBe(true);
    await env.advance(1_000);

    expect(observedAvailability).toContain(false);
    expect(observedAvailability.at(-1)).toBe(true);
    expect(store.getCharacterSnapshot(available.characterId).quotaExhausted).toBe(true);
    unsubscribe();
  });

  it('restores a sparse exhausted character authority even when account authority is stale', () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    const dayId = getBeijingPeriods(new Date(env.wall)).day;
    const resetAtEpochMs = getApplausePeriodEndMs('day', dayId)!;
    storage.setItem(APPLAUSE_QUOTA_STORAGE_KEY, JSON.stringify({
      schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
      data: {
        sessionKey: TEST_AUTH_SESSION_KEY,
        request: { dayId, resetAtEpochMs, hasLocalAuthority: false },
        characters: [{
          characterId: character.characterId,
          request: { dayId, resetAtEpochMs, hasLocalAuthority: true },
          localSnapshot: {
            policy: 'applause-character-day',
            characterId: character.characterId,
            dayId,
            remaining: 0,
            resetAtEpochMs,
          },
        }],
      },
    }));

    const store = authenticatedStore(env.value);

    expect(store.getQuotaSnapshot(character.characterId)).toMatchObject({
      state: 'unknown',
      remaining: 200,
      effectiveRemaining: 0,
      limitingDimension: 'character',
      character: {
        state: 'exhausted',
        remaining: 0,
        hasLocalAuthority: true,
      },
    });
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      quotaExhausted: true,
      writeDisabled: false,
    });
  });

  it('rolls back a whole mixed batch and discards later work only for the exhausted character', async () => {
    const env = new FakeClientEnvironment();
    const exhausted = ACTIVE_APPLAUSE_CHARACTERS[0];
    const available = ACTIVE_APPLAUSE_CHARACTERS[1];
    let resolveFirstPost: ((response: Response) => void) | undefined;
    let postCount = 0;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
      if (init?.method === 'POST') {
        postCount += 1;
        const increments = decodePostedIncrements(init.body);
        if (postCount === 1) {
          return new Promise<Response>((resolve) => { resolveFirstPost = resolve; });
        }
        return postResponse(env.wall, increments, 119, 1, 74);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(exhausted.characterId);
    store.applaud(available.characterId);
    await env.advance(1_000);
    store.applaud(exhausted.characterId);
    store.applaud(available.characterId);

    const quota = quotaResponse(env.wall, 120, exhausted.characterId, 0);
    const resetSeconds = quota.headers.get('RateLimit')?.match(/;t=(\d+)/u)?.[1];
    if (!resetSeconds) throw new Error('Expected quota reset seconds');
    resolveFirstPost?.(new Response(JSON.stringify({
      schemaVersion: APPLAUSE_SCHEMA_VERSION,
      data: {
        error: { code: 'RATE_LIMITED', message: '请求过于频繁' },
      },
    }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        Date: quota.headers.get('Date')!,
        RateLimit: quota.headers.get('RateLimit')
          + `, "applause-character-day";id=${available.characterId};r=75;t=${resetSeconds}`,
        'Retry-After': '14400',
      },
    }));
    await env.flush();

    expect(store.getCharacterSnapshot(exhausted.characterId)).toMatchObject({
      optimisticDelta: 0,
      quotaExhausted: true,
      writeDisabled: false,
    });
    expect(store.getCharacterSnapshot(available.characterId)).toMatchObject({
      optimisticDelta: 1,
      quotaExhausted: false,
      writeDisabled: false,
    });

    await env.advance(1_000);
    const posts = env.fetchMock.mock.calls.filter(([, requestInit]) => requestInit?.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(decodePostedIncrements(posts[1][1]?.body)).toEqual([
      { characterId: available.characterId, delta: 1 },
    ]);
  });

  it('notifies only the clicked character and the independent quota slice', () => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const store = authenticatedStore(env.value);
    const other = ACTIVE_APPLAUSE_CHARACTERS[1];
    const characterListener = vi.fn();
    const otherListener = vi.fn();
    const quotaListener = vi.fn();
    store.subscribeCharacter(character.characterId, characterListener);
    store.subscribeCharacter(other.characterId, otherListener);
    store.subscribeQuota(quotaListener);

    store.applaud(character.characterId);

    expect(characterListener).toHaveBeenCalledTimes(1);
    expect(otherListener).not.toHaveBeenCalled();
    expect(quotaListener).toHaveBeenCalledTimes(1);
  });

  it('requests quota once on the first click, persists authority, and uses POST snapshots afterward', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    let week = 0;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 173);
      if (init?.method === 'POST') {
        const increments = decodePostedIncrements(init.body);
        week += increments.reduce((sum, increment) => sum + increment.delta, 0);
        return postResponse(env.wall, increments, 170, week);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    expect(store.applaud(character.characterId)).toBe(true);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'unknown',
      remaining: 200,
      pending: 1,
    });
    expect(env.fetchMock.mock.calls.filter(([input]) => isQuotaRequest(input))).toHaveLength(1);
    await env.flush();
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 172,
      hasLocalAuthority: true,
    });

    store.applaud(character.characterId);
    store.applaud(character.characterId);
    expect(env.fetchMock.mock.calls.filter(([input]) => isQuotaRequest(input))).toHaveLength(1);
    await env.advance(1_000);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 170,
      pending: 0,
      inFlight: 0,
    });

    const refreshedEnv = new FakeClientEnvironment();
    refreshedEnv.value.sessionStorage = storage;
    refreshedEnv.fetchMock.mockResolvedValue(jsonResponse(weeklyBody()));
    const refreshed = authenticatedStore(refreshedEnv.value);
    expect(refreshed.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 170,
      hasLocalAuthority: true,
    });
    refreshed.applaud(character.characterId);
    await refreshedEnv.flush();
    expect(refreshedEnv.fetchMock.mock.calls.filter(
      ([input]) => isQuotaRequest(input),
    )).toHaveLength(0);
  });

  it('does not restore a stale pre-write quota as authoritative after refresh', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 173);
      if (init?.method === 'POST') {
        const increments = decodePostedIncrements(init.body);
        const appliedAt = new Date(env.wall).toISOString();
        return appliedResponse(appliedAt, increments.map((increment) => ({
          ...increment,
          counts: uniformCounts(1),
        })));
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.flush();
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 172,
    });

    await env.advance(1_000);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'stale',
      remaining: 173,
      hasLocalAuthority: true,
    });
    const persisted = JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!);
    expect(persisted.data.request.hasLocalAuthority).toBe(false);
    expect(persisted.data).not.toHaveProperty('localSnapshot');

    const refreshedEnv = new FakeClientEnvironment();
    refreshedEnv.value.sessionStorage = storage;
    refreshedEnv.fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const refreshed = authenticatedStore(refreshedEnv.value);
    expect(refreshed.getQuotaSnapshot()).toMatchObject({
      state: 'unknown',
      remaining: 200,
      hasLocalAuthority: false,
    });
    refreshed.applaud(character.characterId);
    expect(refreshedEnv.fetchMock.mock.calls.filter(
      ([input]) => isQuotaRequest(input),
    )).toHaveLength(0);
  });

  it('accepts a newer server quota after an external reset', async () => {
    const env = new FakeClientEnvironment();
    let postCount = 0;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 50);
      if (init?.method === 'POST') {
        const increments = decodePostedIncrements(init.body);
        postCount += 1;
        return postResponse(env.wall, increments, 200 - postCount, postCount);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.flush();
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 49,
    });

    await env.advance(1_000);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 199,
    });

    store.applaud(character.characterId);
    await env.advance(1_000);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 198,
    });
  });

  it.each(['network rejection', 'server 503'] as const)(
    'marks quota stale after an ambiguous POST %s',
    async (failure) => {
      const storage = window.sessionStorage;
      const env = new FakeClientEnvironment();
      env.value.sessionStorage = storage;
      env.fetchMock.mockImplementation(async (input, init) => {
        if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 10);
        if (init?.method === 'POST') {
          if (failure === 'network rejection') throw new TypeError('response lost');
          return jsonResponse({
            schemaVersion: APPLAUSE_SCHEMA_VERSION,
            data: {
              error: { code: 'SERVICE_UNAVAILABLE', message: '服务暂时不可用' },
            },
          }, 503, { 'Retry-After': '60' });
        }
        return jsonResponse(weeklyBody());
      });
      const store = authenticatedStore(env.value);

      store.applaud(character.characterId);
      await env.flush();
      expect(store.getQuotaSnapshot()).toMatchObject({
        state: 'authoritative',
        remaining: 9,
      });

      await env.advance(1_000);
      expect(store.getQuotaSnapshot()).toMatchObject({
        state: 'stale',
        remaining: 10,
        hasLocalAuthority: true,
      });
      const persisted = JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!);
      expect(persisted.data.request.hasLocalAuthority).toBe(false);
      expect(persisted.data).not.toHaveProperty('localSnapshot');
    },
  );

  it('invalidates persisted quota authority before an outstanding keepalive unload', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 173);
      if (init?.method === 'POST') return new Promise<Response>(() => undefined);
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);
    const cleanup = store.startLifecycle();
    try {
      store.applaud(character.characterId);
      await env.flush();
      expect(store.getQuotaSnapshot()).toMatchObject({
        state: 'authoritative',
        remaining: 172,
      });

      const pageHide = new Event('pagehide') as PageTransitionEvent;
      Object.defineProperty(pageHide, 'persisted', { value: false });
      window.dispatchEvent(pageHide);
      await env.flush();

      const posts = postsOf(env);
      expect(posts).toHaveLength(1);
      expect(posts[0][1]?.keepalive).toBe(true);
      expect(store.getQuotaSnapshot()).toMatchObject({
        state: 'stale',
        remaining: 172,
        inFlight: 1,
      });
      const persisted = JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!);
      expect(persisted.data.request.hasLocalAuthority).toBe(false);
      expect(persisted.data).not.toHaveProperty('localSnapshot');
    } finally {
      cleanup();
    }
  });

  it('lets server quota authority replace a client-clock marker from a later day', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.wall = Date.parse('2026-07-11T12:00:00.000Z');
    const serverNow = Date.parse('2026-07-10T12:00:00.000Z');
    env.fetchMock.mockImplementation(async (input) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, serverNow, 0, 0);
      throw new Error('No POST should be sent after server quota exhaustion');
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.flush();

    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'exhausted',
      remaining: 0,
      dayId: '2026-07-10',
      hasLocalAuthority: true,
    });
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      optimisticDelta: 0,
      quotaExhausted: true,
      writeDisabled: false,
    });
    expect(JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!)).toMatchObject({
      schemaVersion: 4,
      data: {
        request: { dayId: '2026-07-10', hasLocalAuthority: true },
        localSnapshot: { dayId: '2026-07-10', remaining: 0 },
      },
    });
  });

  it('lets a quota GET at zero cancel unsent work and survive refresh until midnight', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.fetchMock.mockImplementation(async (input) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 0, 0);
      throw new Error('No POST should be sent after quota exhaustion');
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);
    await env.flush();
    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'exhausted', remaining: 0 });
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      optimisticDelta: 0,
      quotaExhausted: true,
      writeDisabled: false,
    });
    expect(store.getGlobalSnapshot().notice?.messageKey).toBe('dailyApplauseExhausted');
    await env.advance(3_000);
    expect(postsOf(env)).toHaveLength(0);

    await env.advance(4 * 60 * 60 * 1000 - 3_000);
    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'unknown', remaining: 200 });
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
  });

  it('allows the final batch to exceed the visible remainder and exhausts only after success', async () => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 10);
      if (init?.method === 'POST') {
        return postResponse(env.wall, decodePostedIncrements(init.body), 0, 20);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.flush();
    for (let index = 1; index < 20; index += 1) {
      expect(store.applaud(character.characterId)).toBe(true);
    }
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 0,
      pending: 20,
    });
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);

    await env.advance(1_000);
    const post = env.fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(decodePostedIncrements(post?.[1]?.body)).toEqual([
      { characterId: character.characterId, delta: 20 },
    ]);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 20,
      optimisticDelta: 0,
      quotaExhausted: true,
      writeDisabled: false,
    });
    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'exhausted', remaining: 0 });
    expect(store.getGlobalSnapshot().notice?.messageKey).toBe('dailyApplauseExhausted');
  });

  it('does not cancel an in-flight POST when quota GET reaches zero, but drops later pending work', async () => {
    const env = new FakeClientEnvironment();
    let resolveQuota: ((response: Response) => void) | undefined;
    let resolvePost: ((response: Response) => void) | undefined;
    let posted: Array<{ characterId: number; delta: number }> = [];
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) {
        return new Promise<Response>((resolve) => { resolveQuota = resolve; });
      }
      if (init?.method === 'POST') {
        posted = decodePostedIncrements(init.body);
        return new Promise<Response>((resolve) => { resolvePost = resolve; });
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.advance(1_000);
    expect(posted).toEqual([{ characterId: character.characterId, delta: 1 }]);
    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(2);

    resolveQuota?.(quotaResponse(env.wall, 0, character.characterId, 0));
    await env.flush();
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      optimisticDelta: 1,
      quotaExhausted: true,
      writeDisabled: false,
    });

    resolvePost?.(postResponse(env.wall, posted, 0, 1));
    await env.flush();
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 1,
      optimisticDelta: 0,
      quotaExhausted: true,
      writeDisabled: false,
    });
    expect(postsOf(env)).toHaveLength(1);
  });

  it('keeps quota exhaustion inspectable even when the rejection also carries Retry-After', async () => {
    const env = new FakeClientEnvironment();
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return new Promise<Response>(() => undefined);
      if (init?.method === 'POST') {
        const quota = quotaResponse(env.wall - 1_000, 0, character.characterId, 0);
        return new Response(JSON.stringify({
          schemaVersion: APPLAUSE_SCHEMA_VERSION,
          data: {
            error: { code: 'RATE_LIMITED', message: '请求过于频繁' },
          },
        }), {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            Date: quota.headers.get('Date')!,
            RateLimit: quota.headers.get('RateLimit')!,
            'Retry-After': '20000',
          },
        });
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);

    store.applaud(character.characterId);
    await env.advance(1_000);

    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'exhausted', remaining: 0 });
    expect(store.getGlobalSnapshot()).toMatchObject({
      writeDisabled: false,
      writeDisabledUntilMono: 0,
    });
    expect(store.getGlobalSnapshot().notice?.messageKey).toBe('dailyApplauseExhausted');
  });

  it('keeps a failed daily GET marker across refresh without retrying it', async () => {
    const storage = window.sessionStorage;
    const firstEnv = new FakeClientEnvironment();
    firstEnv.value.sessionStorage = storage;
    firstEnv.fetchMock.mockRejectedValue(new Error('quota unavailable'));
    const first = authenticatedStore(firstEnv.value);
    first.applaud(character.characterId);
    await firstEnv.flush();
    expect(first.getQuotaSnapshot().state).toBe('unknown');

    const secondEnv = new FakeClientEnvironment();
    secondEnv.value.sessionStorage = storage;
    secondEnv.fetchMock.mockResolvedValue(jsonResponse(weeklyBody()));
    const second = authenticatedStore(secondEnv.value);
    second.applaud(character.characterId);
    await secondEnv.flush();
    expect(secondEnv.fetchMock.mock.calls.filter(
      ([input]) => isQuotaRequest(input),
    )).toHaveLength(0);
  });

  it('does not let an initial broadcast erase an in-flight local request marker', () => {
    const storage = window.sessionStorage;
    const hub = new FakeBroadcastHub();
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.value.createBroadcastChannel = () => hub.create() as never;
    env.fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const sender = hub.create();
    const store = authenticatedStore(env.value);
    const cleanup = store.startLifecycle();

    store.applaud(character.characterId);
    const persistedMarker = storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY);
    const dateMs = Date.parse(new Date(env.wall).toUTCString());
    const dayId = getBeijingPeriods(new Date(dateMs)).day;
    const resetAtEpochMs = getApplausePeriodEndMs('day', dayId)!;
    sender.postMessage({
      schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
      data: {
        policy: 'applause-day',
        dayId,
        remaining: 0,
        resetAtEpochMs,
      },
    });

    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'provisional',
      remaining: 0,
      hasLocalAuthority: false,
    });
    expect(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)).toBe(persistedMarker);

    const refreshedEnv = new FakeClientEnvironment();
    refreshedEnv.value.sessionStorage = storage;
    refreshedEnv.fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const refreshed = authenticatedStore(refreshedEnv.value);
    refreshed.applaud(character.characterId);
    expect(refreshedEnv.fetchMock.mock.calls.filter(
      ([input]) => isQuotaRequest(input),
    )).toHaveLength(0);

    sender.close();
    cleanup();
  });

  it('treats broadcast-only zero as a provisional hint and still runs the local first-click GET', async () => {
    const hub = new FakeBroadcastHub();
    const sender = hub.create();
    const exhaustedEnv = new FakeClientEnvironment();
    const freshEnv = new FakeClientEnvironment();
    exhaustedEnv.value.createBroadcastChannel = () => hub.create() as never;
    freshEnv.value.createBroadcastChannel = () => hub.create() as never;
    exhaustedEnv.fetchMock.mockImplementation(async (input) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, exhaustedEnv.wall, 0, 0);
      return jsonResponse(weeklyBody());
    });
    freshEnv.fetchMock.mockImplementation(async (input) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, freshEnv.wall, 200);
      return jsonResponse(weeklyBody());
    });
    const exhausted = authenticatedStore(exhaustedEnv.value);
    const fresh = authenticatedStore(freshEnv.value);
    const cleanupExhausted = exhausted.startLifecycle();
    const cleanupFresh = fresh.startLifecycle();

    exhausted.applaud(character.characterId);
    await exhaustedEnv.flush();
    expect(fresh.getQuotaSnapshot()).toMatchObject({
      state: 'provisional',
      remaining: 0,
      hasLocalAuthority: false,
    });
    expect(fresh.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);

    const longPress = fresh.beginLongPress(character.characterId, true);
    expect(longPress).toMatchObject({ generated: 0, limit: 80 });
    expect(fresh.addLongPress(longPress!.id, 1)).toMatchObject({
      accepted: 1,
      generated: 1,
      limit: 80,
    });
    fresh.cancelLongPress(longPress!.id);

    expect(fresh.applaud(character.characterId)).toBe(true);
    expect(freshEnv.fetchMock.mock.calls.filter(
      ([input]) => isQuotaRequest(input),
    )).toHaveLength(1);
    await freshEnv.flush();
    expect(fresh.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 199,
      hasLocalAuthority: true,
    });
    expect(fresh.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);

    const localQuota = fresh.getQuotaSnapshot();
    sender.postMessage({
      schemaVersion: APPLAUSE_QUOTA_CLIENT_SCHEMA_VERSION,
      data: {
        policy: 'applause-day',
        dayId: localQuota.dayId,
        remaining: 0,
        resetAtEpochMs: localQuota.resetAtEpochMs,
      },
    });
    expect(fresh.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 199,
      baseRemaining: 200,
      hasLocalAuthority: true,
    });

    sender.close();
    cleanupFresh();
    cleanupExhausted();
  });

  it('keeps writes inert until an auth session is bound and clears quota on account switch', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    env.fetchMock.mockImplementation(async (input) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 0, 0);
      return jsonResponse(weeklyBody());
    });
    const store = new ApplauseStore(env.value);
    expect(store.applaud(character.characterId)).toBe(false);
    expect(store.beginLongPress(character.characterId, false)).toBeNull();
    expect(env.fetchMock).not.toHaveBeenCalled();

    store.bindAuthSession('first_auth_session_key_1234');
    await store.ensureQuota();
    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'exhausted', remaining: 0 });
    expect(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)).not.toBeNull();

    store.bindAuthSession('second_auth_session_key_5678');
    expect(store.getQuotaSnapshot()).toMatchObject({ state: 'unknown', remaining: 200 });
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
    expect(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)).toBeNull();
  });

  it('keeps a DPoP authorization and its account quota memory-only', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    const authorizedFetch = vi.fn<typeof fetch>(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
      if (init?.method === 'POST') {
        return postResponse(env.wall, decodePostedIncrements(init.body), 0, 1);
      }
      return jsonResponse(weeklyBody());
    });
    const store = new ApplauseStore(env.value);
    store.bindAuthorization({
      authorizationId: 'd'.repeat(32),
      fetch: authorizedFetch,
      persistence: 'memory-only',
    });

    await store.ensureQuota();
    expect(authorizedFetch).toHaveBeenCalledWith(
      '/api/v1/characters/applause/quota',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(env.fetchMock).not.toHaveBeenCalled();
    expect(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)).toBeNull();

    expect(store.applaud(character.characterId)).toBe(true);
    await env.advance(1_000);
    expect(authorizedFetch).toHaveBeenCalledWith(
      '/api/v1/characters/applause',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)).toBeNull();

    store.bindAuthorization();
    expect(store.applaud(character.characterId)).toBe(false);
  });

  it('keeps an old account POST quota from replacing the newly bound account quota', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    let quotaRequestCount = 0;
    let resolvePost: ((response: Response) => void) | undefined;
    let posted: Array<{ characterId: number; delta: number }> = [];
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) {
        quotaRequestCount += 1;
        return quotaResponseForRequest(
          input,
          env.wall,
          quotaRequestCount === 1 ? 150 : 190,
        );
      }
      if (init?.method === 'POST') {
        posted = decodePostedIncrements(init.body);
        return new Promise<Response>((resolve) => { resolvePost = resolve; });
      }
      return jsonResponse(weeklyBody());
    });
    const store = new ApplauseStore(env.value);
    store.bindAuthSession('first_auth_session_key_1234');

    expect(store.applaud(character.characterId)).toBe(true);
    await env.advance(1_000);
    expect(resolvePost).toBeDefined();

    store.bindAuthSession('second_auth_session_key_5678');
    await store.ensureQuota();
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 190,
    });

    resolvePost?.(postResponse(env.wall, posted, 0, 42));
    await env.flush();

    expect(store.getCharacterSnapshot(character.characterId).confirmedWeek).toBe(42);
    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 190,
    });
    expect(JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!)).toMatchObject({
      data: {
        sessionKey: 'second_auth_session_key_5678',
        localSnapshot: { remaining: 190 },
      },
    });
  });

  it('ignores an old account POST 401 after a new account is bound', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    let resolvePost: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 180);
      if (init?.method === 'POST') {
        return new Promise<Response>((resolve) => { resolvePost = resolve; });
      }
      return jsonResponse(weeklyBody());
    });
    const store = new ApplauseStore(env.value);
    const onRequired = vi.fn();
    document.addEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onRequired);
    try {
      store.bindAuthSession('first_auth_session_key_1234');
      expect(store.applaud(character.characterId)).toBe(true);
      await env.advance(1_000);
      expect(resolvePost).toBeDefined();

      store.bindAuthSession('second_auth_session_key_5678');
      await store.ensureQuota();
      resolvePost?.(jsonResponse({ error: 'UNAUTHORIZED' }, 401));
      await env.flush();

      expect(onRequired).not.toHaveBeenCalled();
      expect(store.getQuotaSnapshot()).toMatchObject({
        state: 'authoritative',
        remaining: 180,
      });
      expect(JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!)).toMatchObject({
        data: { sessionKey: 'second_auth_session_key_5678' },
      });
      expect(store.applaud(character.characterId)).toBe(true);
    } finally {
      document.removeEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onRequired);
    }
  });

  it('does not stale the new account quota when an old account GET rejects', async () => {
    const storage = window.sessionStorage;
    const env = new FakeClientEnvironment();
    env.value.sessionStorage = storage;
    let quotaRequestCount = 0;
    let rejectOldQuota: ((reason?: unknown) => void) | undefined;
    env.fetchMock.mockImplementation(async (input) => {
      if (!isQuotaRequest(input)) return jsonResponse(weeklyBody());
      quotaRequestCount += 1;
      if (quotaRequestCount === 1) {
        return new Promise<Response>((_resolve, reject) => { rejectOldQuota = reject; });
      }
      return quotaResponseForRequest(input, env.wall, 175);
    });
    const store = new ApplauseStore(env.value);
    store.bindAuthSession('first_auth_session_key_1234');
    const oldQuotaRequest = store.prefetchQuota();

    store.bindAuthSession('second_auth_session_key_5678');
    await store.ensureQuota();
    rejectOldQuota?.(new Error('old account quota unavailable'));
    await oldQuotaRequest;

    expect(store.getQuotaSnapshot()).toMatchObject({
      state: 'authoritative',
      remaining: 175,
    });
    expect(JSON.parse(storage.getItem(APPLAUSE_QUOTA_STORAGE_KEY)!)).toMatchObject({
      data: {
        sessionKey: 'second_auth_session_key_5678',
        localSnapshot: { remaining: 175 },
      },
    });
  });

  it('unbinds and announces reauthentication on a write 401 without retrying', async () => {
    const env = new FakeClientEnvironment();
    let postCount = 0;
    env.fetchMock.mockImplementation(async (input, init) => {
      if (isQuotaRequest(input)) return quotaResponseForRequest(input, env.wall, 200);
      if (init?.method === 'POST') {
        postCount += 1;
        return jsonResponse({ error: 'UNAUTHORIZED' }, 401);
      }
      return jsonResponse(weeklyBody());
    });
    const store = authenticatedStore(env.value);
    const onRequired = vi.fn();
    document.addEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onRequired);
    try {
      expect(store.applaud(character.characterId)).toBe(true);
      await env.advance(1_000);
      expect(postCount).toBe(1);
      expect(onRequired).toHaveBeenCalledTimes(1);
      expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(0);
      expect(store.applaud(character.characterId)).toBe(false);
      await env.advance(5_000);
      expect(postCount).toBe(1);
    } finally {
      document.removeEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onRequired);
    }
  });
});
