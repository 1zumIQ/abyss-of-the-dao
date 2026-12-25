import { expect, it, vi } from 'vitest';

import { readObservedEntry } from '@daoyuan/monitoring/entry';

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
const frameworkFetch = vi.hoisted(() => vi.fn());
vi.mock('vinext/server/fetch-handler', () => ({ default: { fetch: frameworkFetch } }));

const workerModule = await import('./cloudflare-worker');

it('exports every entry through the wrapper of its kind, which applies Sentry', () => {
  const entries = Object.fromEntries(Object.entries(workerModule).map(([name, value]) => {
    const observed = readObservedEntry(value);
    return [name, observed?.sentry === true ? observed.kind : 'unwrapped'];
  }));

  // A new export fails here until it goes through `platform/providers/cloudflare/entry`.
  expect(entries).toEqual({
    default: 'worker',
    ResponseStoreRetentionWorkflow: 'workflow',
    WikiCatalogPointer: 'durable_object',
    WikiImageBinding: 'entrypoint',
    WikiCatalogPointerBinding: 'entrypoint',
    WikiSubjectBinding: 'entrypoint',
    WikiPageRefresh: 'entrypoint',
  });
});

it.each([
  '/api/internal/catalog-refresh',
  '/api/%69nternal/catalog-refresh',
  '/api//internal/catalog-refresh',
  '/api%2Finternal/catalog-refresh',
  '/%ff',
])('answers 404 for %s before the framework sees it', async (path) => {
  const context = { waitUntil: () => undefined, passThroughOnException: () => undefined, props: {} } as unknown as ExecutionContext;

  const response = await workerModule.default.fetch(
    new Request(`https://wiki.example${path}`) as Parameters<typeof workerModule.default.fetch>[0], {} as CloudflareEnv, context,
  );

  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(frameworkFetch).not.toHaveBeenCalled();
});
