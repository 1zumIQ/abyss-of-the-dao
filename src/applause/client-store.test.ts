import type { ApplauseClientEnvironment } from './client-store';
import { ApplauseStore } from './client-store';
import { getBeijingPeriods } from './periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from './registry';

type Scheduled = { id: number; at: number; callback: () => void };

class FakeClientEnvironment {
  mono = 0;
  wall = Date.parse('2026-07-10T12:00:00.000Z');
  private nextTimer = 1;
  private timers = new Map<number, Scheduled>();
  fetchMock = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();

  readonly value: ApplauseClientEnvironment = {
    fetch: ((...args: Parameters<typeof fetch>) => this.fetchMock(...args)) as typeof fetch,
    wallNow: () => this.wall,
    monoNow: () => this.mono,
    setTimeout: (callback, delayMs) => {
      const id = this.nextTimer++;
      this.timers.set(id, { id, at: this.mono + Math.max(0, delayMs), callback });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (timer) => {
      this.timers.delete(timer as unknown as number);
    },
  };

  async advance(ms: number): Promise<void> {
    const target = this.mono + ms;
    while (true) {
      const next = [...this.timers.values()]
        .filter((timer) => timer.at <= target)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      this.timers.delete(next.id);
      const delta = next.at - this.mono;
      this.mono = next.at;
      this.wall += delta;
      next.callback();
      await this.flush();
    }
    const remainder = target - this.mono;
    this.mono = target;
    this.wall += remainder;
    await this.flush();
  }

  async flush(): Promise<void> {
    for (let index = 0; index < 32; index += 1) await Promise.resolve();
  }
}

function jsonResponse(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function singleBody(
  character = ACTIVE_APPLAUSE_CHARACTERS[0],
  week = 10,
  asOf = '2026-07-10T12:00:00.000Z',
  total = 1_000,
) {
  return {
    schemaVersion: 1,
    asOf,
    timezone: 'Asia/Shanghai',
    periods: getBeijingPeriods(new Date(asOf)),
    counts: { day: 1, week, month: 3, year: 4, total },
    characterId: character.characterId,
    name: character.name,
  };
}

function bulkBody(week = 10, asOf = '2026-07-10T12:00:00.000Z') {
  return {
    schemaVersion: 1,
    asOf,
    timezone: 'Asia/Shanghai',
    periods: { week: getBeijingPeriods(new Date(asOf)).week },
    characters: ACTIVE_APPLAUSE_CHARACTERS.map((character, index) => ({
      characterId: character.characterId,
      name: character.name,
      week: index === 0 ? week : 0,
    })),
  };
}

function installSuccessfulApi(env: FakeClientEnvironment, initialWeek = 10) {
  let week = initialWeek;
  env.fetchMock.mockImplementation(async (input, init) => {
    if ((init?.method ?? 'GET') === 'POST') {
      const request = JSON.parse(String(init?.body)) as { increments: Array<{ characterId: number; delta: number }> };
      const appliedAt = new Date(env.wall).toISOString();
      const periods = getBeijingPeriods(new Date(appliedAt));
      return jsonResponse({
        schemaVersion: 1,
        appliedAt,
        timezone: 'Asia/Shanghai',
        periods,
        applied: request.increments.map((increment) => {
          week += increment.delta;
          return {
            ...increment,
            counts: { day: week, week, month: week, year: week, total: 1_000 + week },
          };
        }),
      });
    }
    if (String(input) === '/api/v1/characters/applause') {
      return jsonResponse(bulkBody(week, new Date(env.wall).toISOString()));
    }
    const character = ACTIVE_APPLAUSE_CHARACTERS.find((item) => (
      String(input).includes(encodeURIComponent(item.name))
    )) ?? ACTIVE_APPLAUSE_CHARACTERS[0];
    return jsonResponse(singleBody(character, week, new Date(env.wall).toISOString(), 1_000 + week));
  });
}

describe('ApplauseStore', () => {
  it('shows an immediate optimistic increment and flushes after 1s', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = new ApplauseStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await store.ensureCharacter(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).displayWeek).toBe(10);

    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 11,
      optimisticDelta: 1,
    });
    await env.advance(999);
    expect(env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
    await env.advance(1);
    expect(env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      displayWeek: 11,
      optimisticDelta: 0,
    });
  });

  it('coalesces clicks spaced below the 1s idle window', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env);
    const store = new ApplauseStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    await store.ensureCharacter(character.characterId);

    store.applaud(character.characterId);
    await env.advance(800);
    store.applaud(character.characterId);
    await env.advance(800);
    store.applaud(character.characterId);
    await env.advance(999);

    const postCalls = () => env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(postCalls()).toHaveLength(0);
    await env.advance(1);
    expect(postCalls()).toHaveLength(1);
    expect(JSON.parse(String(postCalls()[0][1]?.body))).toMatchObject({
      increments: [{ characterId: character.characterId, delta: 3 }],
    });
  });

  it('forces a continuous-click batch by 3s and keeps at most one POST in flight', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let resolvePost: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(singleBody(character));
      return new Promise<Response>((resolve) => { resolvePost = resolve; });
    });
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
    for (let index = 0; index < 7; index += 1) {
      store.applaud(character.characterId);
      await env.advance(400);
    }
    const postCalls = () => env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(postCalls()).toHaveLength(0);
    await env.advance(200);
    expect(postCalls()).toHaveLength(1);
    store.applaud(character.characterId);
    await env.advance(3000);
    expect(postCalls()).toHaveLength(1);

    const request = JSON.parse(String(postCalls()[0][1]?.body)) as { increments: Array<{ characterId: number; delta: number }> };
    resolvePost?.(jsonResponse({
      schemaVersion: 1,
      appliedAt: new Date(env.wall).toISOString(),
      timezone: 'Asia/Shanghai',
      periods: getBeijingPeriods(new Date(env.wall)),
      applied: request.increments.map((increment) => ({
        ...increment,
        counts: { day: 15, week: 15, month: 15, year: 15, total: 15 },
      })),
    }));
    await env.flush();
    await env.advance(0);
    expect(postCalls()).toHaveLength(2);
  });

  it('drops a failed batch without retrying and preserves only later pending clicks', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    let postAttempts = 0;
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(singleBody(character));
      postAttempts += 1;
      if (postAttempts === 1) throw new TypeError('network failed');
      const request = JSON.parse(String(init.body)) as { increments: Array<{ characterId: number; delta: number }> };
      return jsonResponse({
        schemaVersion: 1,
        appliedAt: new Date(env.wall).toISOString(),
        timezone: 'Asia/Shanghai',
        periods: getBeijingPeriods(new Date(env.wall)),
        applied: request.increments.map((increment) => ({
          ...increment,
          counts: { day: 11, week: 11, month: 11, year: 11, total: 11 },
        })),
      });
    });
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({ displayWeek: 10, optimisticDelta: 0 });
    expect(store.getGlobalSnapshot().notice?.message).toBe('点赞失败');
    await env.advance(5000);
    expect(postAttempts).toBe(1);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(postAttempts).toBe(2);
  });

  it('clears all optimistic work and disables applause on write 429 without auto-resend', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST'
        ? new Response('rate', { status: 429, headers: { 'Retry-After': '2' } })
        : jsonResponse(singleBody(character))
    ));
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 10,
      optimisticDelta: 0,
      writeDisabled: true,
    });
    expect(store.getGlobalSnapshot().notice?.message).toBe('点赞太快了，请稍后再试');
    store.applaud(character.characterId);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(0);
    await env.advance(2000);
    expect(store.getCharacterSnapshot(character.characterId).writeDisabled).toBe(false);
    expect(env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it('honors two-bucket write cooldowns while retaining the 24h read cooldown cap', async () => {
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    const writeEnv = new FakeClientEnvironment();
    writeEnv.fetchMock.mockImplementation(async (_input, init) => (
      init?.method === 'POST'
        ? new Response('rate', { status: 429, headers: { 'Retry-After': '200000' } })
        : jsonResponse(singleBody(character))
    ));
    const writeStore = new ApplauseStore(writeEnv.value);
    await writeStore.ensureCharacter(character.characterId);
    writeStore.applaud(character.characterId);
    await writeEnv.advance(1_000);

    expect(writeStore.getGlobalSnapshot().writeDisabledUntilMono).toBe(172_801_000);

    const readEnv = new FakeClientEnvironment();
    readEnv.fetchMock.mockResolvedValue(new Response('rate', {
      status: 429,
      headers: { 'Retry-After': '200000' },
    }));
    const readStore = new ApplauseStore(readEnv.value);
    await readStore.ensureCharacter(character.characterId);

    expect(readStore.getGlobalSnapshot().readDisabledUntilMono).toBe(86_400_000);
    expect(readStore.getGlobalSnapshot().writeDisabled).toBe(false);
  });

  it('keeps POST available when a GET is rate limited', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return new Response('rate', { status: 429 });
      const request = JSON.parse(String(init.body)) as { increments: Array<{ characterId: number; delta: number }> };
      return jsonResponse({
        schemaVersion: 1,
        appliedAt: new Date(env.wall).toISOString(),
        timezone: 'Asia/Shanghai',
        periods: getBeijingPeriods(new Date(env.wall)),
        applied: request.increments.map((increment) => ({
          ...increment,
          counts: { day: 1, week: 1, month: 1, year: 1, total: 1 },
        })),
      });
    });
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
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
      singleBody(character, 2, '2026-07-10T15:59:59.000Z', 10),
      200,
      { Age: '2' },
    ));
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
    const snapshot = store.getCharacterSnapshot(character.characterId);
    expect(snapshot.periods.day).toBeUndefined();
    expect(snapshot.periods.week?.value).toBe(2);
    expect(snapshot.periods.month?.value).toBe(3);
    expect(snapshot.periods.year?.value).toBe(4);
    expect(snapshot.statsTotal?.value).toBe(10);
  });

  it('deduplicates concurrent bulk reads and deducts CDN Age from local freshness', async () => {
    const env = new FakeClientEnvironment();
    let resolveBulk: ((response: Response) => void) | undefined;
    env.fetchMock.mockImplementation(async () => new Promise<Response>((resolve) => { resolveBulk = resolve; }));
    const store = new ApplauseStore(env.value);
    const firstRead = store.ensureBulk();
    const secondRead = store.ensureBulk();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    resolveBulk?.(jsonResponse(bulkBody(5, new Date(env.wall).toISOString()), 200, { Age: '59' }));
    await Promise.all([firstRead, secondRead]);
    await env.advance(999);
    await store.ensureBulk();
    expect(env.fetchMock).toHaveBeenCalledTimes(1);
    await env.advance(2);
    void store.ensureBulk();
    expect(env.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the weekly ranking snapshot fixed when a confirmed POST updates the button count', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = new ApplauseStore(env.value);
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];

    await store.ensureBulk();
    const rankingBefore = store.getWeeklyRankingSnapshot();
    expect(rankingBefore).toMatchObject({ state: 'ready', weekId: '2026-W28' });
    expect(rankingBefore.counts?.get(character.characterId)).toBe(10);

    store.applaud(character.characterId);
    await env.advance(1000);

    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      confirmedWeek: 11,
      displayWeek: 11,
    });
    expect(store.getWeeklyRankingSnapshot()).toBe(rankingBefore);
    expect(store.getWeeklyRankingSnapshot().counts?.get(character.characterId)).toBe(10);
  });

  it('invalidates the old week and performs one boundary refresh for mounted bulk consumers', async () => {
    const env = new FakeClientEnvironment();
    installSuccessfulApi(env, 10);
    const store = new ApplauseStore(env.value);
    const cleanup = store.registerBulkConsumer();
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

  it('does not automatically retry when the boundary refresh returns an ended week', async () => {
    const env = new FakeClientEnvironment();
    env.wall = Date.parse('2026-07-12T16:00:01.000Z');
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockResolvedValue(jsonResponse(
      singleBody(character, 10, '2026-07-12T15:59:59.000Z'),
      200,
      { Age: '2' },
    ));
    const store = new ApplauseStore(env.value);
    const cleanupLifecycle = store.startLifecycle();
    const cleanupConsumer = store.registerCharacterConsumer(character.characterId);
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

  it('actively aborts a foreground POST at 10s and never replays it', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(singleBody(character));
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      });
    });
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
    store.applaud(character.characterId);
    await env.advance(1000);
    expect(store.getCharacterSnapshot(character.characterId).optimisticDelta).toBe(1);
    await env.advance(10_000);
    expect(store.getCharacterSnapshot(character.characterId)).toMatchObject({
      displayWeek: 10,
      optimisticDelta: 0,
    });
    await env.advance(60_000);
    expect(env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it('flushes at most one keepalive batch in the same hidden epoch', async () => {
    const env = new FakeClientEnvironment();
    const character = ACTIVE_APPLAUSE_CHARACTERS[0];
    env.fetchMock.mockImplementation(async (_input, init) => {
      if (init?.method !== 'POST') return jsonResponse(singleBody(character));
      return new Promise<Response>(() => undefined);
    });
    const store = new ApplauseStore(env.value);
    await store.ensureCharacter(character.characterId);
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

      const posts = env.fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
      expect(posts).toHaveLength(1);
      expect(posts[0][1]?.keepalive).toBe(true);
    } finally {
      cleanup();
      if (visibilityDescriptor) Object.defineProperty(document, 'visibilityState', visibilityDescriptor);
    }
  });
});
