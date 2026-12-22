import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import {
  wikiCatalogCodec,
  wikiCatalogPointerAdvanceCodec,
  wikiCatalogPointerAdvanceResultCodec,
  wikiCurrentPointerCodec,
  wikiDatasetManifestCodec,
  wikiDatasetKeys,
  wikiEntryDocumentCodec,
} from '@daoyuan/content/wiki-dataset';
import { wikiPublicationWorkflowInputCodec } from '@daoyuan/wiki-authoring/publication';

import {
  startScheduledWikiPublication,
} from '@/platform/providers/cloudflare/wiki-publication';
import { WikiPublicationWorkflow } from '@/platform/providers/cloudflare/workflows/wiki-publication';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';
import { recordWorkflowSentryEvents } from '../../../../../tooling/testing/workflow-sentry-transport';

type PublicationSource = typeof import('@daoyuan/wiki-authoring/server/publication-source');
const mocks = vi.hoisted(() => ({
  withWorkshopDb: vi.fn(async (operation: (database: unknown) => unknown) => operation({})),
  readEntries: vi.fn<PublicationSource['readWikiPublicationEntries']>(),
  readSelections: vi.fn<PublicationSource['readWikiPublicationSelections']>(),
}));

vi.mock('@/platform/database', () => ({ withWorkshopDb: mocks.withWorkshopDb }));
vi.mock('@daoyuan/wiki-authoring/server/publication-source', () => ({
  readWikiPublicationEntries: mocks.readEntries,
  readWikiPublicationSelections: mocks.readSelections,
}));

const entryId = '0198c0de-0000-7000-8000-000000000001';
const releaseId = '0198c0de-0000-7000-8000-0000000000aa';

const documents = new Map<string, unknown>();

function selections(
  body: string,
  document?: unknown,
  revisionId = '0198c0de-1111-7000-8000-000000000001',
) {
  documents.set(revisionId, document ?? wikiEntryDocumentCodec.encode({
    id: `workshop:${entryId}`,
    kind: 'lore',
    title: 'Moon Gate',
    aliases: [],
    keywords: [],
    summary: '',
    body,
    images: [],
    sources: [{ kind: 'workshop', releaseId, entryId, version: '1.0.0' }],
    category: 'places',
  }));
  return {
    builtin: [],
    entries: [{
      entryId,
      revisionId,
      sourceReleaseId: releaseId,
      packageId: 'dlc:daoyuan.pack',
      packageTitle: 'Pack',
      editions: [],
    }],
  };
}

/** The Wiki's catalog pointer binding, over memory, speaking its Envelope JSON. */
function createPointer() {
  let catalog: string | null = null;
  const pointer = {
    read: vi.fn(async () => (catalog === null ? null : wikiCurrentPointerCodec.encodeJson({ catalog }))),
    advance: vi.fn(async (request: string) => {
      const { from, to } = wikiCatalogPointerAdvanceCodec.decodeJson(request).data;
      const outcome = catalog === to ? 'current' : catalog === from ? 'advanced' : 'conflict';
      if (outcome === 'advanced') catalog = to;
      return wikiCatalogPointerAdvanceResultCodec.encodeJson({ outcome, catalog });
    }),
  };
  return { pointer, binding: pointer as unknown as CloudflareEnv['WIKI_CATALOG_POINTER'] };
}

/** The KV operations publication uses, over memory, and the Wiki pointer beside them. */
function createNamespace() {
  const values = new Map<string, { value: string; metadata: unknown }>();
  const namespace = {
    get: vi.fn(async (key: string) => values.get(key)?.value ?? null),
    put: vi.fn(async (key: string, value: string, options?: { metadata?: unknown }) => {
      values.set(key, { value, metadata: options?.metadata });
    }),
    list: vi.fn(async ({ prefix = '' }: { prefix?: string }) => ({
      keys: [...values].filter(([name]) => name.startsWith(prefix))
        .map(([name, { metadata }]) => ({ name, metadata })),
      list_complete: true as const,
      cacheStatus: null,
    })),
    delete: vi.fn(async (key: string) => { values.delete(key); }),
  };
  const binding = namespace as unknown as KVNamespace;
  const { pointer, binding: pointerBinding } = createPointer();
  return {
    values,
    namespace,
    binding,
    pointer,
    environment: { WIKI_DATASETS: binding, WIKI_CATALOG_POINTER: pointerBinding },
  };
}

/** Runs one instance that was requested `requestedMsAgo` before it ran. */
function run(task: object, environment: Partial<CloudflareEnv>, requestedMsAgo = 0) {
  const harness = createRecordingWorkflowStep();
  const workflow = new WikiPublicationWorkflow(
    createWorkflowEntrypointTestContext(),
    environment as CloudflareEnv,
  );
  const result = workflow.run({
    payload: task,
    timestamp: new Date(Date.now() - requestedMsAgo),
    instanceId: 'wf-wiki-publication-workers-test',
    workflowName: 'daoyuan-workshop-test-wiki-publication',
  }, harness.step);
  return { harness, result };
}

const publish = wikiPublicationWorkflowInputCodec.encode({ task: 'publish', origin: 'editor' });
const scheduledPublish = wikiPublicationWorkflowInputCodec.encode({ task: 'publish', origin: 'scheduled' });
const retain = wikiPublicationWorkflowInputCodec.encode({ task: 'retain' });
const takedown = wikiPublicationWorkflowInputCodec.encode({
  task: 'takedown',
  entry: { packageId: 'dlc:daoyuan.pack', entryId },
});

/** The JSON records written to one console level in this test. */
function captureRecords(level: 'error' | 'warn' | 'info'): () => Record<string, unknown>[] {
  const spy = vi.spyOn(console, level).mockImplementation(() => undefined);
  return () => spy.mock.calls.map(([serialized]) => JSON.parse(String(serialized)) as Record<string, unknown>);
}

/** Operations the Workflow reported as failed in this test. */
function captureFailureReports(): () => unknown[] {
  const records = captureRecords('error');
  return () => records().map(({ operation }) => operation);
}

beforeEach(() => {
  mocks.withWorkshopDb.mockClear();
  mocks.readSelections.mockReset();
  documents.clear();
  mocks.readEntries.mockReset().mockImplementation(async (_db, entries) => entries.map(entry => ({
    ...entry, document: documents.get(entry.revisionId), editions: [],
  })));
});

afterEach(() => {
  vi.restoreAllMocks();
});

it('publishes current selections and moves the pointer in one step', async () => {
  const { values, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));

  const { harness, result } = run(publish, environment);

  await expect(result).resolves.toMatchObject({ status: 'published', writes: 14, withoutSearch: false, projectedDatasets: 1 });
  expect(harness.stepNames()).toEqual(['publish wiki catalog']);
  expect(mocks.withWorkshopDb).toHaveBeenCalledTimes(1);
  const pointer = wikiCurrentPointerCodec.safeDecodeJson(
    values.get(wikiDatasetKeys.current)?.value ?? '',
  );
  expect(pointer.success && values.has(wikiDatasetKeys.catalog(pointer.data.data.catalog)))
    .toBe(true);
});

it('reads no selected document when the served catalog already has the fingerprint', async () => {
  const { environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));
  await run(publish, environment).result;
  mocks.readEntries.mockClear();

  await expect(run(publish, environment).result).resolves.toMatchObject({ status: 'unchanged', writes: 0 });
  expect(mocks.readEntries).not.toHaveBeenCalled();
});

it('reads only the packages a publish run names once the served catalog lets it carry the others', async () => {
  const { environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));
  await run(publish, environment).result;
  mocks.readSelections.mockReset().mockImplementation(async (_database, packageIds) => (
    packageIds === undefined || packageIds.includes('dlc:daoyuan.pack') ? selections('first') : { builtin: [], entries: [] }
  ));
  const named = wikiPublicationWorkflowInputCodec.encode({
    task: 'publish', origin: 'source_event', packageIds: ['dlc:daoyuan.other'],
  });

  await expect(run(named, environment).result).resolves.toMatchObject({ status: 'unchanged', selections: 'packages' });
  expect(mocks.readSelections).toHaveBeenCalledExactlyOnceWith(expect.anything(), ['dlc:daoyuan.other']);
});

it('advances the Wiki pointer from the catalog it replaced, then writes the operator copy', async () => {
  const { values, pointer, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));
  const published = async () => {
    const result = await run(publish, environment).result;
    if (result.task !== 'publish') throw new Error('Expected a publish run');
    return result;
  };
  const first = await published();
  mocks.readSelections.mockResolvedValue(selections('second', undefined, '0198c0de-1111-7000-8000-000000000002'));
  const second = await published();

  expect(pointer.advance.mock.calls.map(([request]) => wikiCatalogPointerAdvanceCodec.decodeJson(request).data))
    .toEqual([{ from: null, to: first.catalog }, { from: first.catalog, to: second.catalog }]);
  expect(wikiCurrentPointerCodec.decodeJson(values.get(wikiDatasetKeys.current)!.value).data)
    .toEqual({ catalog: second.catalog });
});

it('retries a run whose pointer advance failed and reads the pointer again', async () => {
  const warned = captureRecords('warn');
  const { pointer, environment } = createNamespace();
  pointer.advance.mockRejectedValueOnce(new Error('The Wiki is unavailable'));
  mocks.readSelections.mockResolvedValue(selections('first'));

  const { harness, result } = run(publish, environment);

  await expect(result).resolves.toMatchObject({ status: 'published' });
  expect(harness.calls).toEqual([{ name: 'publish wiki catalog', attempts: 2, delays: [2_000] }]);
  expect(pointer.read).toHaveBeenCalledTimes(2);
  expect(warned()).toMatchObject([{ operation: 'publish_wiki_catalog', attempt: 1, terminal: false }]);
});

it('replays the advance to the served catalog when a retried run finds it published', async () => {
  const warned = captureRecords('warn');
  const { pointer, environment } = createNamespace();
  const apply = pointer.advance.getMockImplementation()!;
  pointer.advance.mockImplementationOnce(async (request) => {
    await apply(request);
    throw new Error('The Wiki answer was lost');
  });
  mocks.readSelections.mockResolvedValue(selections('first'));

  const { harness, result } = run(publish, environment);

  const retried = await result;
  if (retried.task !== 'publish') throw new Error('Expected a publish run');
  expect(retried).toMatchObject({ status: 'unchanged' });
  expect(harness.calls).toEqual([{ name: 'publish wiki catalog', attempts: 2, delays: [2_000] }]);
  expect(pointer.advance.mock.calls.map(([request]) => wikiCatalogPointerAdvanceCodec.decodeJson(request).data))
    .toEqual([{ from: null, to: retried.catalog }, { from: retried.catalog, to: retried.catalog }]);
  expect(warned()).toMatchObject([{ operation: 'publish_wiki_catalog', attempt: 1, terminal: false }]);
});

it('rereads selections when a throttled write is retried', async () => {
  const warned = captureRecords('warn');
  const { values, namespace, environment } = createNamespace();
  namespace.put.mockRejectedValueOnce(new Error('KV PUT failed: 429 Too Many Requests'));
  mocks.readSelections
    .mockResolvedValueOnce(selections('stale'))
    .mockResolvedValue(selections('latest', undefined, '0198c0de-1111-7000-8000-000000000002'));

  const { harness, result } = run(publish, environment);

  await expect(result).resolves.toMatchObject({ status: 'published' });
  expect(harness.calls).toEqual([
    { name: 'publish wiki catalog', attempts: 2, delays: [2_000] },
  ]);
  expect(mocks.readSelections).toHaveBeenCalledTimes(2);
  // The failed attempt may leave resources no catalog names; retention removes
  // them. What the pointer reaches holds the latest selections only.
  const read = (key: string) => values.get(key)?.value ?? '';
  const pointer = wikiCurrentPointerCodec.decodeJson(read(wikiDatasetKeys.current)).data;
  const catalog = wikiCatalogCodec.decodeJson(read(wikiDatasetKeys.catalog(pointer.catalog))).data;
  const manifest = wikiDatasetManifestCodec
    .decodeJson(read(wikiDatasetKeys.dataset(catalog.datasets[0]!.manifest))).data;
  const reached = manifest.entries.map(({ document }) => read(wikiDatasetKeys.entry(document))).join('\n');
  expect(reached).toContain('latest');
  expect(reached).not.toContain('stale');
  expect(warned()).toMatchObject([{ operation: 'publish_wiki_catalog', attempt: 1, terminal: false }]);
});

it('records a step failure the Sentry SDK captures once, with its identity and original cause', async () => {
  const warned = captureRecords('warn');
  const failed = captureRecords('error');
  const { environment } = createNamespace();
  const sentry = recordWorkflowSentryEvents();
  // The database driver's own error, which every attempt of a schema behind the code meets.
  mocks.readSelections.mockImplementation(async () => {
    const driver = Object.assign(new Error('column "operation" does not exist'), { code: '42703' });
    throw new Error('Failed query: select "entry_id"', { cause: driver });
  });

  const { result } = run(publish, { ...environment, ...sentry.environment } as Partial<CloudflareEnv>);
  await expect(result).rejects.toThrow('Failed query');
  await vi.waitFor(() => expect(sentry.events).toHaveLength(1));

  const identity = { operation: 'publish_wiki_catalog', executionId: 'wf-wiki-publication-workers-test' };
  expect(warned()).toMatchObject([1, 2, 3, 4, 5].map((attempt) => ({ ...identity, attempt, terminal: false })));
  expect(failed()).toMatchObject([{
    ...identity, attempt: 6, terminal: true,
    error: { classification: 'database_schema', code: '42703' },
    exception: { cause: { message: 'column "operation" does not exist' } },
  }]);
  expect(sentry.events).toMatchObject([{
    tags: { 'daoyuan.failure_id': failed()[0]!.failureId, 'daoyuan.operation': 'publish_wiki_catalog' },
    contexts: { workshop: { attempt: 6, terminal: true } },
  }]);
});

it('does not retry a selected document that cannot be projected', async () => {
  const reported = captureFailureReports();
  const { values, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('', { schemaVersion: 1, data: {} }));

  const { harness, result } = run(publish, environment);

  await expect(result).rejects.toThrow('invalid document');
  expect(harness.calls).toMatchObject([{ attempts: 1 }]);
  expect(values.size).toBe(0);
  expect(reported()).toEqual(['publish_wiki_catalog']);
});

it('removes expired keys in its own step without reading selections', async () => {
  const { values, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('kept'));
  await run(publish, environment).result;
  const expired = wikiDatasetKeys.entry('e'.repeat(64));
  values.set(expired, { value: '{}', metadata: { writtenAt: '2026-01-01T00:00:00.000Z' } });
  mocks.withWorkshopDb.mockClear();

  const { harness, result } = run(retain, environment);

  await expect(result).resolves.toMatchObject({ status: 'retained', deleted: 1 });
  expect(harness.stepNames()).toEqual(['retain wiki datasets']);
  expect(values.has(expired)).toBe(false);
  expect(values.has(wikiDatasetKeys.current)).toBe(true);
  expect(mocks.withWorkshopDb).not.toHaveBeenCalled();
});

it('takes an entry down after projecting its removal in the same step', async () => {
  const { values, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));
  await run(publish, environment).result;
  // The entry was unpublished since; no run has projected that yet.
  mocks.readSelections.mockResolvedValue({ builtin: [], entries: [] });

  const { harness, result } = run(takedown, environment);

  await expect(result).resolves.toMatchObject({ task: 'takedown', status: 'taken_down', catalogs: 1, remaining: 0 });
  expect(harness.stepNames()).toEqual(['take down wiki entry']);
  expect([...values.values()].filter(({ value }) => value.includes(entryId))).toEqual([]);
  expect(values.has(wikiDatasetKeys.current)).toBe(true);
});

it('fails a takedown of an entry that is still published, without retrying', async () => {
  const reported = captureFailureReports();
  const { values, environment } = createNamespace();
  mocks.readSelections.mockResolvedValue(selections('first'));

  const { harness, result } = run(takedown, environment);

  await expect(result).rejects.toThrow('still published');
  expect(harness.calls).toMatchObject([{ name: 'take down wiki entry', attempts: 1 }]);
  expect([...values.values()].some(({ value }) => value.includes(entryId))).toBe(true);
  expect(reported()).toEqual(['take_down_wiki_entry']);
});

it('records every run, and warns when the scheduled run or a late run had to publish', async () => {
  const runs = captureRecords('info');
  const warnings = captureRecords('warn');
  const { environment } = createNamespace();

  mocks.readSelections.mockResolvedValue(selections('first'));
  await run(publish, environment).result;
  await run(scheduledPublish, environment).result;
  expect(runs()).toMatchObject([
    { event: 'wiki.publication_run', task: 'publish', origin: 'editor', status: 'published', writes: 14, projectedDatasets: 1 },
    { event: 'wiki.publication_run', task: 'publish', origin: 'scheduled', status: 'unchanged' },
  ]);
  expect(runs()[0]).toMatchObject({ executionId: 'wf-wiki-publication-workers-test', lagMs: expect.any(Number) });
  expect(warnings()).toEqual([]);

  // A selection whose own request went missing waits for the scheduled run.
  mocks.readSelections.mockResolvedValue(selections('second', undefined, '0198c0de-1111-7000-8000-000000000002'));
  await run(scheduledPublish, environment).result;
  // A requested run that waited ten minutes for its turn.
  mocks.readSelections.mockResolvedValue(selections('third', undefined, '0198c0de-1111-7000-8000-000000000003'));
  await run(publish, environment, 10 * 60 * 1_000).result;

  expect(warnings()).toMatchObject([
    {
      level: 'warning',
      operation: 'observe_wiki_publication_lag',
      executionId: 'wf-wiki-publication-workers-test',
      error: { kind: 'WikiPublicationReconciled' },
    },
    { level: 'warning', operation: 'observe_wiki_publication_lag', error: { kind: 'WikiPublicationLagged' } },
  ]);
  expect((warnings()[1]!.error as { durationMs: number }).durationMs).toBeGreaterThanOrEqual(10 * 60 * 1_000);
});

it.each([
  ['an unbound namespace', publish, {}, 'publish_wiki_catalog', 'binding_missing'],
  ['an unbound Wiki catalog pointer', publish, { namespaceOnly: true }, 'publish_wiki_catalog', 'binding_missing'],
  ['an unknown task', { schemaVersion: 1, data: { task: 'rebuild' } }, { bound: true }, 'run_wiki_publication_workflow', 'input_invalid'],
  // An input queued before a run named its origin.
  ['a publish run without an origin', { schemaVersion: 1, data: { task: 'publish' } }, { bound: true }, 'run_wiki_publication_workflow', 'input_invalid'],
])('stops before any step on %s and names the rejection', async (_label, payload, options, operation, reason) => {
  const records = captureRecords('error');
  const environment = 'bound' in options
    ? createNamespace().environment
    : 'namespaceOnly' in options ? { WIKI_DATASETS: createNamespace().binding } : {};

  const { harness, result } = run(payload, environment);

  await expect(result).rejects.toThrow();
  expect(harness.calls).toEqual([]);
  expect(mocks.readSelections).not.toHaveBeenCalled();
  expect(records()).toMatchObject([{ operation, error: { kind: 'WikiPublicationWorkflowRejected', reason } }]);
});

const unlimited = new AbortController().signal;

it('starts a publish and a retention run on schedule only where the namespace is bound', async () => {
  const create = vi.fn(async () => ({ id: 'instance' }));
  const workflow = { create } as unknown as CloudflareEnv['WIKI_PUBLICATION_WORKFLOW'];

  await startScheduledWikiPublication({ WIKI_PUBLICATION_WORKFLOW: workflow }, unlimited);
  expect(create).not.toHaveBeenCalled();

  await startScheduledWikiPublication({
    WIKI_PUBLICATION_WORKFLOW: workflow,
    ...createNamespace().environment,
  }, unlimited);
  expect(create.mock.calls).toEqual([[{ params: scheduledPublish }], [{ params: retain }]]);
});

it('reports a scheduled start that fails and still starts the other run', async () => {
  const reported = captureFailureReports();
  const create = vi.fn(async () => ({ id: 'instance' }))
    .mockRejectedValueOnce(new Error('Workflows API unavailable'));
  const workflow = { create } as unknown as CloudflareEnv['WIKI_PUBLICATION_WORKFLOW'];

  await startScheduledWikiPublication({
    WIKI_PUBLICATION_WORKFLOW: workflow,
    ...createNamespace().environment,
  }, unlimited);

  expect(create.mock.calls).toEqual([[{ params: scheduledPublish }], [{ params: retain }]]);
  expect(reported()).toEqual(['start_wiki_publication']);
});
