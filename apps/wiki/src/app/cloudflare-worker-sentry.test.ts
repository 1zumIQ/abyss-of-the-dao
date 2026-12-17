import { AsyncLocalStorage } from 'node:async_hooks';

import { parseEnvelope, type ErrorEvent } from '@sentry/core';
import { afterEach, expect, it, vi } from 'vitest';

import { wikiCatalogPointerAdvanceCodec, wikiCurrentPointerCodec, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';

vi.mock('cloudflare:workers', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  // The platform's base classes, which the Worker's entries extend.
  DurableObject: class {
    constructor(readonly ctx: unknown, readonly env: unknown) {}
  },
  WorkflowEntrypoint: class {},
  WorkerEntrypoint: class {
    constructor(readonly ctx: unknown, readonly env: unknown) {}
  },
}));
// The purge route answers as a failed purge.
vi.mock('vinext/server/fetch-handler', () => ({
  default: { fetch: vi.fn(async () => new Response(null, { status: 500 })) },
}));

const { WikiCatalogPointer, WikiPageRefresh } = await import('./cloudflare-worker');

const ENABLED = {
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
  SENTRY_DSN: 'https://public@sentry.example/42',
  WIKI_DATASETS: {
    get: async (key: string) => (key === wikiDatasetKeys.current
      ? wikiCurrentPointerCodec.encodeJson({ catalog: 'a'.repeat(64) })
      : null),
  },
};

afterEach(() => vi.restoreAllMocks());

function recordSentryEvents(): ErrorEvent[] {
  const events: ErrorEvent[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    for (const [header, payload] of parseEnvelope(init?.body as string | Uint8Array)[1]) {
      if (header.type === 'event') events.push(payload as ErrorEvent);
    }
    return new Response(null, { status: 200 });
  });
  return events;
}

/** An invocation's context: what it waits for, and an object's memory storage. */
function invocationContext(exports?: unknown) {
  const waits: Promise<unknown>[] = [];
  const values = new Map<string, unknown>();
  let ready: Promise<void> = Promise.resolve();
  const context = {
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    passThroughOnException() {},
    props: {},
    id: { name: 'catalog' },
    exports,
    storage: {
      get: async (key: string) => structuredClone(values.get(key)),
      put: async (key: string, value: unknown) => { values.set(key, structuredClone(value)); },
      getAlarm: async () => null,
      setAlarm: async () => undefined,
      deleteAlarm: async () => undefined,
    },
    blockConcurrencyWhile: (callback: () => Promise<void>) => (ready = callback()),
  };
  return { context, settled: async () => { await ready; await Promise.all(waits); } };
}

it('sends a page refresh the pointer\'s alarm could not run to Sentry once', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const events = recordSentryEvents();
  const refreshInvocation = invocationContext();
  const refresh = new WikiPageRefresh(refreshInvocation.context as never, ENABLED as never);
  // Workers RPC runs the entrypoint as an invocation of its own, outside the
  // caller's context, and hands the caller a copy of the rejection.
  const ownInvocation = AsyncLocalStorage.snapshot();
  const exports = {
    WikiPageRefresh: {
      refresh: (target: string) => ownInvocation(() => refresh.refresh(target)).catch((error: unknown) => {
        throw Object.assign(new Error((error as Error).message), { name: (error as Error).name });
      }),
    },
  };
  const pointerInvocation = invocationContext(exports);
  const pointer = new WikiCatalogPointer(pointerInvocation.context as never, ENABLED as never);
  await pointerInvocation.settled();
  await pointer.advance(wikiCatalogPointerAdvanceCodec.encodeJson({ from: 'a'.repeat(64), to: 'b'.repeat(64) }));

  await pointer.alarm();
  await Promise.all([refreshInvocation.settled(), pointerInvocation.settled()]);

  // The catalog pointer, which owns the purge, reports it; the entrypoint sends nothing of its own.
  expect(events.map((event) => event.tags?.['wiki.event'])).toEqual(['wiki_page_refresh_failure']);
});
