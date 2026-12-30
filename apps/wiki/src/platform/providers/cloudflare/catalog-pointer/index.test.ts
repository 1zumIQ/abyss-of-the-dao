// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  wikiCatalogPointerAdvanceCodec,
  wikiCatalogPointerAdvanceResultCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
} from '@daoyuan/content/wiki-dataset';

vi.mock('cloudflare:workers', () => ({
  DurableObject: class {
    constructor(readonly ctx: unknown, readonly env: unknown) {}
  },
}));

import { WikiCatalogPointer } from '.';

/** The object's wall clock, which each test moves by hand. */
const START = Date.parse('2026-11-12T00:00:00.000Z');
let current = START;
const now = () => current;

const revision = (letter: string) => letter.repeat(64);

/** What the fake storage throws for an alarm write it loses. */
const alarmWriteLost = new Error('The alarm could not be set');

type ContextOptions = Readonly<{
  stored?: ReadonlyMap<string, unknown>;
  /** The alarm already set when the object starts. */
  alarm?: number | null;
  /** How many of the next alarm writes fail without setting the alarm. */
  lostAlarmWrites?: number;
}>;

/** A Durable Object context over memory, with the refresh entrypoint stubbed. */
function createContext(options: ContextOptions = {}) {
  const values = new Map<string, unknown>(options.stored);
  let ready: Promise<void> = Promise.resolve();
  const context = {
    alarm: options.alarm ?? null,
    /** Every alarm time this context set, in order. */
    alarmWrites: [] as number[],
    lostAlarmWrites: options.lostAlarmWrites ?? 0,
    refresh: vi.fn(async (_target: string) => undefined),
    storage: {
      get: async (key: string) => structuredClone(values.get(key)),
      put: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
      getAlarm: async () => context.alarm,
      setAlarm: async (at: number) => {
        if (context.lostAlarmWrites > 0) {
          context.lostAlarmWrites -= 1;
          throw alarmWriteLost;
        }
        context.alarm = at;
        context.alarmWrites.push(at);
      },
      deleteAlarm: async () => { context.alarm = null; },
    },
    blockConcurrencyWhile: (callback: () => Promise<void>) => {
      ready = callback();
      return ready;
    },
    get exports() {
      return { WikiPageRefresh: { refresh: context.refresh } };
    },
    ready: () => ready,
  };
  return context;
}

type PointerOptions = ContextOptions & Readonly<{
  /** The catalog the `wiki:current` copy names. */
  copy?: string;
  /** The copy's bytes, where they are not a valid pointer. */
  copyBytes?: string;
}>;

async function createPointer(options: PointerOptions = {}, context = createContext(options)) {
  const namespace = {
    get: vi.fn(async (key: string) => (
      key === wikiDatasetKeys.current && options.copy !== undefined
        ? wikiCurrentPointerCodec.encodeJson({ catalog: options.copy })
        : options.copyBytes ?? null
    )),
  };
  const pointer = new WikiCatalogPointer(
    context as unknown as DurableObjectState,
    { WIKI_DATASETS: namespace as unknown as KVNamespace },
    { now },
  );
  await context.ready();
  return { pointer, context };
}

async function advance(pointer: WikiCatalogPointer, from: string | null, to: string) {
  const answer = await pointer.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from, to }));
  return wikiCatalogPointerAdvanceResultCodec.decodeJson(answer).data;
}

type Context = ReturnType<typeof createContext>;
type Created = Awaited<ReturnType<typeof createPointer>>;

/**
 * Delivers the alarm as the runtime does: a delivered alarm is no longer set,
 * so it reads as unset while the handler runs, until the handler sets another.
 */
async function fire(pointer: WikiCatalogPointer, context: Context) {
  context.alarm = null;
  await pointer.alarm();
}

const refreshed = (context: Context) => (
  context.refresh.mock.calls.map(([target]) => JSON.parse(target) as unknown)
);

/** The refresh target of one transition between the catalogs these letters name. */
const transition = (previous: string, current: string) => ({
  kind: 'transitions',
  transitions: [{ previous: revision(previous), current: revision(current) }],
});

/** What a restarted object finds in storage. */
const storedState = async (context: Context) => new Map([['state', await context.storage.get('state')]]);

/** The error records the object wrote. */
const loggedErrors = () => (
  vi.mocked(console.error).mock.calls.map(([record]) => JSON.parse(String(record)) as unknown)
);

/**
 * Captures the warning records the object writes from here to the end of the
 * test. The shared console guard fails a test on any warning it does not
 * capture, so a test that captures none expects none.
 */
function captureWarnings() {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  return () => warn.mock.calls.map(([record]) => JSON.parse(String(record)) as unknown);
}

beforeEach(() => {
  current = START;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('WikiCatalogPointer', () => {
  it('adopts the namespace copy once, with nothing to refresh', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('a') }));
    expect(context.alarm).toBeNull();
  });

  it('answers null while nothing is published', async () => {
    const { pointer } = await createPointer();

    expect(pointer.read()).toBeNull();
  });

  it('advances only from the catalog it serves', async () => {
    const { pointer } = await createPointer({ copy: revision('a') });

    await expect(advance(pointer, revision('b'), revision('c'))).resolves.toEqual({
      outcome: 'conflict',
      catalog: revision('a'),
    });
    await expect(advance(pointer, revision('a'), revision('b'))).resolves.toEqual({
      outcome: 'advanced',
      catalog: revision('b'),
    });
    // A retried advance whose answer was lost.
    await expect(advance(pointer, revision('a'), revision('b'))).resolves.toEqual({
      outcome: 'current',
      catalog: revision('b'),
    });
  });

  it('refreshes the transition at once, then repeats the purge after renders settle', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    expect(context.alarm).toBe(now());

    await fire(pointer, context);
    expect(refreshed(context)).toEqual([transition('a', 'b')]);
    const settleAt = context.alarm!;
    expect(settleAt).toBeGreaterThan(now());

    // An alarm before the settle time purges nothing.
    await fire(pointer, context);
    expect(refreshed(context)).toHaveLength(1);
    current = settleAt;
    await fire(pointer, context);
    expect(refreshed(context)).toEqual([transition('a', 'b'), transition('a', 'b')]);
    expect(context.alarm).toBeNull();
  });

  it('keeps its state across a restart', async () => {
    const first = await createPointer({ copy: revision('a') });
    await advance(first.pointer, revision('a'), revision('b'));

    const { pointer } = await createPointer({ copy: revision('a'), stored: await storedState(first.context) });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
  });

  it('adopts the copy and refreshes everything when its stored state cannot be read', async () => {
    const { pointer, context } = await createPointer({
      copy: revision('b'),
      stored: new Map([['state', { schemaVersion: 1, data: { catalog: 'not a revision' } }]]),
    });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
    expect(context.alarm).toBe(now());
    await fire(pointer, context);
    expect(refreshed(context)).toEqual([{ kind: 'all' }]);
  });

  it.each([
    { state: 'unreadable', reason: 'copy-missing', stored: new Map([['state', { schemaVersion: 9 }]]) },
    { state: 'unreadable', reason: 'copy-unreadable', stored: new Map([['state', { schemaVersion: 9 }]]), copyBytes: '{}' },
    { state: 'absent', reason: 'copy-unreadable', copyBytes: 'not json' },
  ])('refuses to start and stores nothing when the catalog is unknown: $state state, $reason', async ({ stored, copyBytes, state, reason }) => {
    const options = { ...(stored && { stored }), ...(copyBytes && { copyBytes }) };
    const context = createContext(options);

    await expect(createPointer(options, context)).rejects.toMatchObject({ state, reason, cause: expect.anything() });
    expect(await context.storage.get('state')).toEqual(stored?.get('state'));
    expect(context.alarm).toBeNull();

    // A readable copy recovers the object without a repair of its state.
    const { pointer } = await createPointer({ ...options, copy: revision('b') });
    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
  });

  it('refreshes everything after the first publication', async () => {
    const { pointer, context } = await createPointer();
    await advance(pointer, null, revision('a'));

    await fire(pointer, context);

    expect(refreshed(context)).toEqual([{ kind: 'all' }]);
  });

  it('refreshes consecutive unrefreshed transitions together', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    await advance(pointer, revision('b'), revision('c'));

    await fire(pointer, context);

    expect(refreshed(context)).toEqual([{
      kind: 'transitions',
      transitions: [
        { previous: revision('a'), current: revision('b') },
        { previous: revision('b'), current: revision('c') },
      ],
    }]);
  });

  it('refreshes only new advances during successive purges and repeats the full sequence once at settle', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    // A real second a → b transition must survive even though the first was purged.
    for (const [from, to] of [['b', 'a'], ['a', 'b'], ['b', 'c']] as const) {
      context.refresh.mockImplementationOnce(async () => {
        await advance(pointer, revision(from), revision(to));
      });
      await fire(pointer, context);
      expect(context.alarm).toBe(now());
    }
    await fire(pointer, context);

    const immediate = [transition('a', 'b'), transition('b', 'a'), transition('a', 'b'), transition('b', 'c')];
    expect(refreshed(context)).toEqual(immediate);
    current = context.alarm!;
    await fire(pointer, context);
    expect(refreshed(context).at(-1)).toEqual({
      kind: 'transitions',
      transitions: immediate.flatMap((target) => target.transitions),
    });
  });

  it('refreshes again when the catalog advances during a full purge', async () => {
    const { pointer, context } = await createPointer();
    await advance(pointer, null, revision('a'));
    context.refresh.mockImplementationOnce(async () => {
      await advance(pointer, revision('a'), revision('b'));
    });

    await fire(pointer, context);
    expect(context.alarm).toBe(now());
    await fire(pointer, context);

    expect(refreshed(context)).toEqual([{ kind: 'all' }, { kind: 'all' }]);
  });

  it('reports a failed refresh and retries it with backoff', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    context.refresh
      .mockRejectedValueOnce(new Error('The Response Store is unavailable'))
      .mockRejectedValueOnce(new Error('The Response Store is unavailable'));

    await fire(pointer, context);
    const firstRetry = context.alarm! - now();
    await fire(pointer, context);
    const secondRetry = context.alarm! - now();
    expect(firstRetry).toBeGreaterThan(0);
    expect(secondRetry).toBeGreaterThan(firstRetry);
    await fire(pointer, context);

    // The third attempt purged, so what remains is the settle repeat.
    expect(refreshed(context).at(-1)).toEqual(transition('a', 'b'));
    expect(context.alarm).toBeGreaterThan(now());
    expect(loggedErrors()).toMatchObject([
      { event: 'wiki_page_refresh_failure', stage: 'refresh', attempt: 1 },
      { event: 'wiki_page_refresh_failure', stage: 'refresh', attempt: 2 },
    ]);
  });

  it.each([
    ['the same advance', 'a', 'b', 'current'],
    ['an advance to the served catalog', 'b', 'b', 'current'],
    ['a stale advance', 'c', 'd', 'conflict'],
  ] as const)('restores the refresh whose alarm write failed on %s', async (_name, from, to, outcome) => {
    const { pointer, context } = await createPointer({ copy: revision('a'), lostAlarmWrites: 1 });
    await expect(advance(pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);
    expect(context.alarm).toBeNull();
    const warnings = captureWarnings();

    await expect(advance(pointer, revision(from), revision(to))).resolves.toEqual({ outcome, catalog: revision('b') });

    expect(context.alarm).toBe(now());
    await fire(pointer, context);
    expect(refreshed(context)).toEqual([transition('a', 'b')]);
    expect(warnings()).toMatchObject([{ event: 'wiki_catalog_pointer_alarm_restored' }]);
  });

  it.each([
    ['refresh', 'an advance', async ({ pointer, context }: Created) => {
      context.lostAlarmWrites = 1;
      await expect(advance(pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);
    }],
    ['settle', 'the alarm handler', async ({ pointer, context }: Created) => {
      await advance(pointer, revision('a'), revision('b'));
      context.lostAlarmWrites = 1;
      await expect(fire(pointer, context)).rejects.toBe(alarmWriteLost);
    }],
  ] as const)('reports a restored %s alarm that %s lost', async (stage, _writer, loseAlarm) => {
    const created = await createPointer({ copy: revision('a') });
    await loseAlarm(created);
    const warnings = captureWarnings();

    await advance(created.pointer, revision('a'), revision('b'));

    expect(warnings()).toMatchObject([
      { event: 'wiki_catalog_pointer_alarm_restored', stage, scope: 'transitions' },
    ]);
  });

  it('rejects an advance that moves nothing when it cannot restore the alarm, so the run retries', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a'), lostAlarmWrites: 2 });
    await expect(advance(pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);
    const warnings = captureWarnings();

    await expect(advance(pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);

    expect(context.alarm).toBeNull();
    expect(warnings()).toEqual([]);
  });

  it.each([
    ['an advance to the served catalog', 'b', 'b', 'current'],
    ['a stale advance', 'c', 'd', 'conflict'],
  ] as const)('sets no alarm on %s once its refresh has settled', async (_name, from, to, outcome) => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    await fire(pointer, context);
    current = context.alarm!;
    await fire(pointer, context);
    const warnings = captureWarnings();

    await expect(advance(pointer, revision(from), revision(to))).resolves.toEqual({ outcome, catalog: revision('b') });

    expect(context.alarm).toBeNull();
    expect(warnings()).toEqual([]);
  });

  it.each([
    ['the settle repeat', (_context: Context): void => undefined],
    ['the retry of a failed refresh', (context: Context) => {
      context.refresh.mockRejectedValueOnce(new Error('The Response Store is unavailable'));
    }],
  ] as const)('restores %s after the alarm handler lost its own alarm write', async (_name, prepare) => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    prepare(context);
    context.lostAlarmWrites = 1;
    await expect(fire(pointer, context)).rejects.toBe(alarmWriteLost);
    expect(context.alarm).toBeNull();
    const warnings = captureWarnings();

    await advance(pointer, revision('a'), revision('b'));

    // The restored alarm, once due, runs the stored work.
    current = context.alarm!;
    await fire(pointer, context);
    expect(refreshed(context)).toEqual([transition('a', 'b'), transition('a', 'b')]);
    expect(warnings()).toMatchObject([{ event: 'wiki_catalog_pointer_alarm_restored' }]);
  });

  it('restores the alarm of a pending refresh when the object restarts', async () => {
    const first = await createPointer({ copy: revision('a'), lostAlarmWrites: 1 });
    await expect(advance(first.pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);

    const { pointer, context } = await createPointer({ stored: await storedState(first.context) });

    expect(context.alarm).toBe(now());
    await fire(pointer, context);
    expect(refreshed(context)).toEqual([transition('a', 'b')]);
  });

  it('restores a settling purge at its settle time when the object restarts', async () => {
    const first = await createPointer({ copy: revision('a') });
    await advance(first.pointer, revision('a'), revision('b'));
    await fire(first.pointer, first.context);
    const settleAt = first.context.alarm;
    expect(settleAt).toBeGreaterThan(now());

    const { context } = await createPointer({ stored: await storedState(first.context) });

    expect(context.alarm).toBe(settleAt);
  });

  it.each([
    ['a replayed advance', async (first: Created) => {
      await advance(first.pointer, revision('a'), revision('b'));
      return first.context;
    }],
    ['a restart', async (first: Created) => {
      const restarted = await createPointer({ stored: await storedState(first.context), alarm: first.context.alarm });
      return restarted.context;
    }],
  ] as const)('keeps the time of a retry waiting out its backoff across %s', async (_name, act) => {
    const first = await createPointer({ copy: revision('a') });
    await advance(first.pointer, revision('a'), revision('b'));
    first.context.refresh.mockRejectedValueOnce(new Error('The Response Store is unavailable'));
    await fire(first.pointer, first.context);
    const retryAt = first.context.alarm!;
    expect(retryAt).toBeGreaterThan(now());

    const context = await act(first);

    expect(context.alarm).toBe(retryAt);
  });

  it('leaves the next alarm to a refresh that is running', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    context.refresh.mockImplementationOnce(async () => {
      await advance(pointer, revision('a'), revision('b'));
    });
    const warnings = captureWarnings();

    await fire(pointer, context);

    // The advance's immediate alarm, then the handler's settle repeat: the
    // replay during the purge wrote none.
    expect(context.alarmWrites).toHaveLength(2);
    expect(context.alarm).toBeGreaterThan(now());
    expect(warnings()).toEqual([]);
  });

  it('keeps serving the pointer when its alarm cannot be restored at start', async () => {
    const first = await createPointer({ copy: revision('a'), lostAlarmWrites: 1 });
    await expect(advance(first.pointer, revision('a'), revision('b'))).rejects.toBe(alarmWriteLost);

    // Resolves only once the object started without being reset.
    const { pointer, context } = await createPointer({ stored: await storedState(first.context), lostAlarmWrites: 1 });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
    expect(context.alarm).toBeNull();
    expect(loggedErrors()).toMatchObject([{ event: 'wiki_catalog_pointer_alarm_restore_failure' }]);
  });
});
