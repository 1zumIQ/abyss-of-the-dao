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
vi.mock('vinext/server/fetch-handler', () => ({ default: { fetch: vi.fn() } }));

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
    WikiPageRefresh: 'entrypoint',
  });
});
