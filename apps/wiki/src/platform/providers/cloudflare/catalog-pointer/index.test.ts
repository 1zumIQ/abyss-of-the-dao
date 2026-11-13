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

const revision = (letter: string) => letter.repeat(64);

/** A Durable Object context over memory, with the refresh entrypoint stubbed. */
function createContext(stored: ReadonlyMap<string, unknown> = new Map()) {
  const values = new Map<string, unknown>(stored);
  let ready: Promise<void> = Promise.resolve();
  const context = {
    alarm: null as number | null,
    refresh: vi.fn(async (_target: string) => undefined),
    storage: {
      get: async (key: string) => structuredClone(values.get(key)),
      put: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
      setAlarm: async (at: number) => { context.alarm = at; },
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

async function createPointer(options: Readonly<{ copy?: string; stored?: ReadonlyMap<string, unknown> }> = {}) {
  const context = createContext(options.stored);
  const namespace = {
    get: vi.fn(async (key: string) => (
      key === wikiDatasetKeys.current && options.copy !== undefined
        ? wikiCurrentPointerCodec.encodeJson({ catalog: options.copy })
        : null
    )),
  };
  const pointer = new WikiCatalogPointer(
    context as unknown as DurableObjectState,
    { WIKI_DATASETS: namespace as unknown as KVNamespace },
  );
  await context.ready();
  return { pointer, context };
}

async function advance(pointer: WikiCatalogPointer, from: string | null, to: string) {
  const answer = await pointer.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from, to }));
  return wikiCatalogPointerAdvanceResultCodec.decodeJson(answer).data;
}

const refreshed = (context: ReturnType<typeof createContext>) => (
  context.refresh.mock.calls.map(([target]) => JSON.parse(target) as unknown)
);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-11-12T00:00:00.000Z') });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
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
    expect(context.alarm).toBe(Date.now());

    await pointer.alarm();
    const transition = { kind: 'transitions', transitions: [{ previous: revision('a'), current: revision('b') }] };
    expect(refreshed(context)).toEqual([transition]);
    const settleAt = context.alarm!;
    expect(settleAt).toBeGreaterThan(Date.now());

    // An alarm before the settle time purges nothing.
    await pointer.alarm();
    expect(refreshed(context)).toHaveLength(1);
    vi.setSystemTime(settleAt);
    await pointer.alarm();
    expect(refreshed(context)).toEqual([transition, transition]);
    expect(context.alarm).toBeNull();
  });

  it('keeps its state across a restart', async () => {
    const first = await createPointer({ copy: revision('a') });
    await advance(first.pointer, revision('a'), revision('b'));
    const stored = new Map([['state', await first.context.storage.get('state')]]);

    const { pointer } = await createPointer({ copy: revision('a'), stored });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
  });

  it('adopts the copy and refreshes everything when its stored state cannot be read', async () => {
    const { pointer, context } = await createPointer({
      copy: revision('b'),
      stored: new Map([['state', { schemaVersion: 1, data: { catalog: 'not a revision' } }]]),
    });

    expect(pointer.read()).toBe(wikiCurrentPointerCodec.encodeJson({ catalog: revision('b') }));
    expect(context.alarm).toBe(Date.now());
    await pointer.alarm();
    expect(refreshed(context)).toEqual([{ kind: 'all' }]);
  });

  it('refreshes everything after the first publication', async () => {
    const { pointer, context } = await createPointer();
    await advance(pointer, null, revision('a'));

    await pointer.alarm();

    expect(refreshed(context)).toEqual([{ kind: 'all' }]);
  });

  it('refreshes consecutive unrefreshed transitions together', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    await advance(pointer, revision('b'), revision('c'));

    await pointer.alarm();

    expect(refreshed(context)).toEqual([{
      kind: 'transitions',
      transitions: [
        { previous: revision('a'), current: revision('b') },
        { previous: revision('b'), current: revision('c') },
      ],
    }]);
  });

  it('keeps a transition that advanced during a refresh for the next alarm', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    context.refresh.mockImplementationOnce(async () => {
      await advance(pointer, revision('b'), revision('c'));
    });

    await pointer.alarm();
    expect(context.alarm).toBe(Date.now());
    await pointer.alarm();

    expect(refreshed(context).at(-1)).toEqual({
      kind: 'transitions',
      transitions: [
        { previous: revision('a'), current: revision('b') },
        { previous: revision('b'), current: revision('c') },
      ],
    });
  });

  it('reports a failed refresh and retries it with backoff', async () => {
    const { pointer, context } = await createPointer({ copy: revision('a') });
    await advance(pointer, revision('a'), revision('b'));
    context.refresh
      .mockRejectedValueOnce(new Error('The Response Store is unavailable'))
      .mockRejectedValueOnce(new Error('The Response Store is unavailable'));

    await pointer.alarm();
    const firstRetry = context.alarm! - Date.now();
    await pointer.alarm();
    const secondRetry = context.alarm! - Date.now();
    expect(firstRetry).toBeGreaterThan(0);
    expect(secondRetry).toBeGreaterThan(firstRetry);
    await pointer.alarm();

    // The third attempt purged, so what remains is the settle repeat.
    expect(refreshed(context).at(-1)).toEqual({
      kind: 'transitions',
      transitions: [{ previous: revision('a'), current: revision('b') }],
    });
    expect(context.alarm).toBeGreaterThan(Date.now());
    const records = vi.mocked(console.error).mock.calls.map(([record]) => JSON.parse(String(record)) as unknown);
    expect(records).toMatchObject([
      { event: 'wiki_page_refresh_failure', stage: 'refresh', attempt: 1 },
      { event: 'wiki_page_refresh_failure', stage: 'refresh', attempt: 2 },
    ]);
  });
});
