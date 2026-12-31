import { beforeEach, describe, expect, it, vi } from 'vitest';

import { parseWikiQueueQuery } from '@/app/workshop/_lib/wiki-query';
import {
  enabledWorkshopEnvironment,
  fromForeignOrigin,
  jsonMutationRequest,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import type { WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import {
  WIKI_RUN_NOT_RETRYABLE_CODE,
  wikiBulkResponseSchema,
  wikiQueueResponseSchema,
  wikiRunResponseSchema,
  wikiRunsResponseSchema,
} from '@daoyuan/workshop-administration/domain';

const runs = vi.hoisted(() => ({
  countUnresolvedWikiGenerationFailures: vi.fn(),
  listWikiGenerationRuns: vi.fn(),
  readWikiGenerationRun: vi.fn(),
  readWikiGenerationRunFailures: vi.fn(),
}));
const queue = vi.hoisted(() => ({
  countWikiQueues: vi.fn(),
  listWikiQueue: vi.fn(),
  listWikiQueueWorks: vi.fn(),
  markWikiRevisionsReviewed: vi.fn(),
  readWikiQueueEntries: vi.fn(),
  readWikiQueueTargets: vi.fn(),
  wikiBulkOperationId: (operationId: string, entryId: string) => `${operationId.slice(0, 24)}${entryId.slice(24)}`,
}));
const revisions = vi.hoisted(() => ({ setWikiEntryVisibility: vi.fn() }));
vi.mock('@daoyuan/wiki-authoring/server/generation-runs', () => runs);
vi.mock('@daoyuan/wiki-authoring/server/wiki-queue', () => queue);
vi.mock('@daoyuan/wiki-authoring/server/entry-revisions', () => revisions);

const { createWikiAdministrationHttpHandlers } = await import('./administration-handlers');
type Dependencies = Parameters<typeof createWikiAdministrationHttpHandlers>[0];

const ACTOR = '018f0000-0000-7000-8000-0000000000d1';
const OPERATION = '018f0000-0000-7000-8000-0000000000c1';
const RUN = '018f0000-0000-7000-8000-0000000000f1';
const WORK = '018f0000-0000-7000-8000-0000000000e1';
const RELEASE = '018f0000-0000-7000-8000-0000000000aa';
const [A, B] = ['018f0000-0000-7000-8000-00000000000a', '018f0000-0000-7000-8000-00000000000b'];
const HEAD = '018f0000-0000-7000-8000-0000000000b1';
const NOW = new Date('2026-11-15T00:00:00.000Z');

const release = {
  document: {
    entries: { [`entry_${A}`]: { type: 'character', content: { displayName: '云中子', worldbook: { keys: [], content: '' } } } },
  } as unknown as ReleaseDocument,
};

function handlers(overrides: Partial<Dependencies> = {}) {
  const dependencies = {
    environment: enabledWorkshopEnvironment,
    requireAccess: vi.fn(async () => ACTOR),
    database: (async (operation: (database: never) => Promise<unknown>) => operation({} as never)) as Dependencies['database'],
    loadRelease: vi.fn(async () => release),
    startGeneration: vi.fn<Dependencies['startGeneration']>(),
    runGenerationOperation: async () => { throw new Error('Unexpected generation operation'); },
    requestPublication: vi.fn(async () => 'started' as const),
    now: () => NOW,
    ...overrides,
  } satisfies Dependencies;
  return { http: createWikiAdministrationHttpHandlers(dependencies), dependencies };
}

function get(path: string): Request {
  return workshopRequest(path);
}

function post(path: string, body: unknown): Request {
  return jsonMutationRequest(path, body);
}

const runRow = {
  runId: RUN, packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', version: '0.9.4',
  releaseId: RELEASE, trigger: 'source_event', event: 'release_published', actor: null, retryOfRunId: null,
  scope: 'release', rewrite: false, fallback: false, model: 'anthropic:direct/writer@default', lanes: 2,
  planned: 3, written: 1, skipped: 1, failed: 2, status: 'partial',
  startedAt: new Date('2026-11-14T07:35:00.000Z'), finishedAt: new Date('2026-11-14T07:41:40.000Z'), retried: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  runs.countUnresolvedWikiGenerationFailures.mockResolvedValue(2);
});

describe('the Wiki queue read', () => {
  it('offers works to the generation dialog without loading entries or their releases', async () => {
    const works = [{
      packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', publisherDisplayName: null,
      version: '0.9.4', entries: 5, missing: 1, outdated: 0,
    }];
    queue.listWikiQueueWorks.mockResolvedValue(works);
    const { http, dependencies } = handlers();
    const response = await http.listQueue(get('/workshop/api/admin/wiki/queue?view=works'));

    expect(await response.json()).toEqual({ schemaVersion: 1, data: { works } });
    expect(queue.listWikiQueue).not.toHaveBeenCalled();
    expect(dependencies.loadRelease).not.toHaveBeenCalled();
  });

  it('reads a queue page with its counts and the entries\' names from their release', async () => {
    queue.listWikiQueue.mockResolvedValue({
      items: [{
        entryId: A, kind: 'character', packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展',
        version: '0.9.4', releaseId: RELEASE, head: null, sortAt: NOW,
      }],
      total: 1,
      counts: { unreviewed: 4, missing: 1, outdated: 0, hidden: 0, all: 5 },
      works: [{
        packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展', publisherDisplayName: null,
        version: '0.9.4', entries: 5, missing: 1, outdated: 0,
      }],
      models: [],
      nextCursor: null,
    });
    const response = await handlers().http.listQueue(get(`/workshop/api/admin/wiki/queue?queue=missing&work=${WORK}`));
    expect(response.status).toBe(200);
    const view = wikiQueueResponseSchema.parse(await response.json()).data;
    expect(view.items[0]).toMatchObject({ entryId: A, name: '云中子', head: null });
    expect(view).toMatchObject({ total: 1, failedRuns: 2, counts: { unreviewed: 4 } });
    expect(queue.listWikiQueue).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      queue: 'missing', packageRecordId: WORK, limit: 50,
    }));
  });

  it('reads a release only for entries whose page has no title', async () => {
    const item = (entryId: string, version: string, head: unknown) => ({
      entryId, kind: 'character', packageRecordId: WORK, packageId: 'dlc:daoyuan.pack', title: '青云宗扩展',
      version, releaseId: RELEASE, head, sortAt: NOW,
    });
    const page = (title: string | null) => ({
      revisionId: HEAD, title, visibility: 'listed', contentAuthor: 'agent', sourceCurrent: true,
      model: null, sourceVersion: '0.9.4', writtenAt: NOW, reviewedAt: null,
    });
    queue.listWikiQueue.mockResolvedValue({
      items: [item(B, '0.9.3', page('Titled page')), item(A, '0.9.4', page(null))],
      total: 2,
      counts: { unreviewed: 2, missing: 0, outdated: 0, hidden: 0, all: 2 },
      works: [],
      models: [],
      nextCursor: null,
    });
    const { http, dependencies } = handlers();

    const view = wikiQueueResponseSchema.parse(await (await http.listQueue(get('/workshop/api/admin/wiki/queue'))).json()).data;

    expect(view.items.map(({ name }) => name)).toEqual([null, '云中子']);
    expect(dependencies.loadRelease).toHaveBeenCalledExactlyOnceWith({ packageId: 'dlc:daoyuan.pack', version: '0.9.4' });
  });

  it('refuses a query it does not take', async () => {
    expect(parseWikiQueueQuery(get('/q?queue=runs'))).toBeNull();
    expect(parseWikiQueueQuery(get('/q?q=a&q=b'))).toBeNull();
    expect((await handlers().http.listQueue(get('/workshop/api/admin/wiki/queue?unknown=1'))).status).toBe(400);
  });
});

describe('the Wiki bulk actions', () => {
  it('hides an action from another site before checking access', async () => {
    const { http, dependencies } = handlers();
    const response = await http.bulk(fromForeignOrigin(post('/workshop/api/admin/wiki/queue/bulk', {})));
    expect(response.status).toBe(404);
    expect(dependencies.requireAccess).not.toHaveBeenCalled();
  });

  it('marks the rows of a page reviewed by their shown revisions', async () => {
    queue.markWikiRevisionsReviewed.mockResolvedValue(1);
    const response = await handlers().http.bulk(post('/workshop/api/admin/wiki/queue/bulk', {
      schemaVersion: 1,
      data: {
        operationId: OPERATION,
        target: { type: 'entries', entries: [{ entryId: A, revisionId: HEAD }, { entryId: B, revisionId: null }] },
        action: { type: 'mark_reviewed' },
      },
    }));
    expect(wikiBulkResponseSchema.parse(await response.json()).data)
      .toEqual({ action: 'mark_reviewed', changed: 1, unchanged: 1, remaining: false });
    expect(queue.markWikiRevisionsReviewed).toHaveBeenCalledWith(expect.anything(), { revisionIds: [HEAD], actorProfileId: ACTOR });
  });

  it('hides a whole queue round by round with the reason, and starts one publication', async () => {
    queue.readWikiQueueTargets.mockResolvedValue(Array.from({ length: 51 }, (_, index) => ({
      entryId: A, packageId: 'dlc:daoyuan.pack', title: 'Pack', headRevisionId: index === 0 ? HEAD : null,
    })));
    revisions.setWikiEntryVisibility.mockResolvedValue({ status: 'selected', revision: {} });
    const subject = handlers();
    const filter = { queue: 'unreviewed', search: '', packageRecordId: null, kind: 'all', model: null };
    const response = await subject.http.bulk(post('/workshop/api/admin/wiki/queue/bulk', {
      schemaVersion: 1,
      data: { operationId: OPERATION, target: { type: 'filter', filter }, action: { type: 'hide', reason: 'Spoils the ending' } },
    }));
    expect(wikiBulkResponseSchema.parse(await response.json()).data)
      .toEqual({ action: 'hide', changed: 1, unchanged: 49, remaining: true, publication: 'started' });
    expect(queue.readWikiQueueTargets).toHaveBeenCalledWith(expect.anything(), filter, 'listed', 51);
    expect(revisions.setWikiEntryVisibility).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      entryId: A, base: HEAD, actorProfileId: ACTOR, visibility: 'hidden', reason: 'Spoils the ending',
    }));
    // Only the hidden entry's package is published again.
    expect(subject.dependencies.requestPublication).toHaveBeenCalledExactlyOnceWith([A]);
  });

  it('plans a regeneration per work that rewrites the named entries', async () => {
    queue.readWikiQueueEntries.mockResolvedValue([
      { entryId: A, packageId: 'dlc:daoyuan.pack', title: 'Pack', headRevisionId: HEAD },
    ]);
    const plan: WikiGenerationStart = {
      status: 'ready', packageId: 'dlc:daoyuan.pack', model: 'm', sdkRevision: 'a'.repeat(40),
      runs: [{
        release: { releaseId: RELEASE, version: '0.9.4' }, fallback: false, entries: 1,
        kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 }, runId: null,
        lanes: [{ lane: 0, groups: 1, entries: 1, workflowRunId: null }],
      }],
    };
    const subject = handlers({ startGeneration: vi.fn(async () => plan) });
    const response = await subject.http.bulk(post('/workshop/api/admin/wiki/queue/bulk', {
      schemaVersion: 1,
      data: {
        operationId: OPERATION,
        target: { type: 'entries', entries: [{ entryId: A, revisionId: HEAD }] },
        action: { type: 'regenerate', apply: false },
      },
    }));
    expect(wikiBulkResponseSchema.parse(await response.json()).data).toEqual({
      action: 'regenerate',
      overflow: false,
      works: [{
        packageId: 'dlc:daoyuan.pack', title: 'Pack', status: 'ready', reason: null, entries: 1,
        kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 }, lanes: 1, runIds: [],
      }],
    });
    expect(subject.dependencies.startGeneration).toHaveBeenCalledWith({
      packageId: 'dlc:daoyuan.pack', entryIds: [A], review: true, apply: false,
      origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: null },
    });
  });

  it('returns the admitted works when the queue filter has since changed', async () => {
    const target = { type: 'filter', filter: { queue: 'missing', search: '', packageRecordId: null, kind: 'all', model: null } };
    const original = {
      action: 'regenerate', overflow: false,
      works: [{
        packageId: 'dlc:daoyuan.pack', title: 'Pack', status: 'ready', reason: null,
        entries: 1, kept: { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 },
        lanes: 1, runIds: [RUN],
      }],
    };
    queue.readWikiQueueTargets.mockResolvedValue([]);
    const subject = handlers({
      runGenerationOperation: async (identity, read) => {
        expect(identity).toEqual({ id: OPERATION, actorProfileId: ACTOR, command: 'regenerate', input: target });
        return read(original, new Set());
      },
    });
    const response = await subject.http.bulk(post('/workshop/api/admin/wiki/queue/bulk', {
      schemaVersion: 1, data: { operationId: OPERATION, target, action: { type: 'regenerate', apply: true } },
    }));
    expect(wikiBulkResponseSchema.parse(await response.json()).data).toEqual(original);
    expect(subject.dependencies.startGeneration).not.toHaveBeenCalled();
  });
});

describe('the generation runs', () => {
  it('lists a page of runs with every queue\'s count', async () => {
    runs.listWikiGenerationRuns.mockResolvedValue({ items: [runRow], total: 1, nextCursor: null });
    queue.countWikiQueues.mockResolvedValue({ unreviewed: 4, missing: 1, outdated: 0, hidden: 0, all: 5 });
    const response = await handlers().http.listRuns(get('/workshop/api/admin/wiki/runs'));
    expect(response.status).toBe(200);
    expect(wikiRunsResponseSchema.parse(await response.json()).data).toMatchObject({
      items: [{ runId: RUN, status: 'partial' }],
      total: 1,
      counts: { unreviewed: 4, missing: 1, outdated: 0, hidden: 0, all: 5 },
      failedRuns: 2,
    });
  });

  it('opens a run to its outcomes, naming entries without a page from the release', async () => {
    runs.readWikiGenerationRun.mockResolvedValue({
      run: runRow,
      entries: [{ entryId: A, title: null, lane: 0, outcome: 'failed', reason: 'timeout', problems: null, revisionId: null, settledAt: NOW }],
    });
    const response = await handlers().http.getRun(get(`/workshop/api/admin/wiki/runs/${RUN}`), Promise.resolve({ runId: RUN }));
    expect(wikiRunResponseSchema.parse(await response.json()).data).toMatchObject({
      run: { runId: RUN, trigger: { type: 'event', event: 'release_published' }, status: 'partial' },
      entries: [{ entryId: A, name: '云中子', kind: 'character', outcome: 'failed', reason: 'timeout' }],
    });
  });

  it('retries a finished run\'s failures as the actor, and refuses a running one', async () => {
    runs.readWikiGenerationRunFailures.mockResolvedValue({ packageId: 'dlc:daoyuan.pack', status: 'partial', entryIds: [A, B], rewrite: true });
    const startGeneration = vi.fn<Dependencies['startGeneration']>().mockResolvedValue({
      status: 'unavailable', reason: 'disabled', problems: [],
    });
    const subject = handlers({
      startGeneration,
      runGenerationOperation: async (identity, _read, prepare) => {
        expect(identity).toEqual({ id: OPERATION, actorProfileId: ACTOR, command: 'retry', input: { runId: RUN } });
        const { requests, result } = await prepare();
        return result(await Promise.all(requests.map((request) => startGeneration(request))));
      },
    });
    const request = post(`/workshop/api/admin/wiki/runs/${RUN}/retry`, {});
    request.headers.set('Idempotency-Key', OPERATION);
    const retried = await subject.http.retryRun(request, Promise.resolve({ runId: RUN }));
    expect(retried.status).toBe(200);
    expect(subject.dependencies.startGeneration).toHaveBeenCalledWith({
      packageId: 'dlc:daoyuan.pack', entryIds: [A, B], apply: true, review: true,
      origin: { trigger: 'manual', actorProfileId: ACTOR, retryOfRunId: RUN },
    });

    runs.readWikiGenerationRunFailures.mockResolvedValue({ packageId: 'dlc:daoyuan.pack', status: 'running', entryIds: [A], rewrite: false });
    const running = await subject.http.retryRun(post(`/workshop/api/admin/wiki/runs/${RUN}/retry`, {}), Promise.resolve({ runId: RUN }));
    expect(running.status).toBe(409);
    expect(await running.json()).toMatchObject({ data: { code: WIKI_RUN_NOT_RETRYABLE_CODE } });
  });
});
