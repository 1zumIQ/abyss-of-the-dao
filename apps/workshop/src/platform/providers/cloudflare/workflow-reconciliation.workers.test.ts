import { DrizzleQueryError } from 'drizzle-orm';
import { beforeEach, expect, it, vi } from 'vitest';

import type { UnsettledPublicationWorkflow } from '@daoyuan/publication/server/workflow-reconciliation';
import type {
  ScriptReviewExpiredSettlement,
  ScriptReviewUnsettledRun,
} from '@daoyuan/script-review/server/execution-recovery';
import type { failPendingWikiGenerationLane, WikiGenerationUnsettledLane } from '@daoyuan/wiki-authoring/server/generation-runs';
import type { UnsettledValidationRun } from '@daoyuan/validation/server/workflow-start';

import { reconcileWorkshopWorkflows } from './workflow-reconciliation';

const mocks = vi.hoisted(() => ({
  validationList: vi.fn<() => Promise<readonly UnsettledValidationRun[]>>(async () => []),
  validationPending: vi.fn<() => Promise<boolean>>(async () => true),
  validationSettleExpired: vi.fn<() => Promise<boolean>>(async () => false),
  validationSettle: vi.fn(async () => true),
  publicationList: vi.fn<() => Promise<readonly UnsettledPublicationWorkflow[]>>(async () => []),
  publicationSettle: vi.fn(async () => 'settled'),
  scriptReviewList: vi.fn<() => Promise<readonly ScriptReviewUnsettledRun[]>>(async () => []),
  scriptReviewSettleExpired: vi.fn<(run: ScriptReviewUnsettledRun) => Promise<ScriptReviewExpiredSettlement>>(
    async () => false,
  ),
  scriptReviewSettle: vi.fn<(run: ScriptReviewUnsettledRun) => Promise<boolean>>(async () => true),
  releaseReview: vi.fn(async () => undefined),
  wikiLanes: vi.fn<() => Promise<readonly WikiGenerationUnsettledLane[]>>(async () => []),
  wikiFailPending: vi.fn<typeof failPendingWikiGenerationLane>(async () => true),
  report: vi.fn(),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({ reportWorkshopFailure: mocks.report }));

vi.mock('agents', () => ({ getAgentByName: async () => ({ releaseReview: mocks.releaseReview }) }));

vi.mock('@daoyuan/publication/server/workflow-reconciliation', () => ({
  createWorkshopPublicationReconciliationService: () => ({
    listUnsettled: mocks.publicationList,
    settleTerminal: mocks.publicationSettle,
  }),
}));
vi.mock('@daoyuan/validation/server/workflow-start', () => ({
  createWorkshopValidationReconciler: () => ({
    listUnsettled: mocks.validationList,
    settleExpired: mocks.validationSettleExpired,
    settleTerminal: mocks.validationSettle,
  }),
  isValidationWorkflowStartPending: mocks.validationPending,
}));
vi.mock('@daoyuan/script-review/server/execution-recovery', () => ({
  createScriptReviewExecutionRecovery: () => ({
    listUnsettledRuns: mocks.scriptReviewList,
    settleExpired: mocks.scriptReviewSettleExpired,
    settleAbandonedRun: mocks.scriptReviewSettle,
  }),
}));

vi.mock('@daoyuan/wiki-authoring/server/generation-runs', () => ({
  readUnsettledWikiGenerationLanes: mocks.wikiLanes,
  failPendingWikiGenerationLane: mocks.wikiFailPending,
}));
vi.mock('@/platform/database', () => ({
  withWorkshopDb: async (operation: (database: unknown) => unknown) => operation({}),
  createWorkshopTransactionRunner: () => async (operation: (transaction: unknown) => unknown) => operation({}),
}));

const unlimited = new AbortController().signal;

beforeEach(() => {
  vi.clearAllMocks();
});

const publicationAt = (index: number) => ({
  releasePublicationId: `019b1022-8a8e-7a86-96e8-3d458ac3740${index}`,
  attemptId: `019b1022-8a8e-7a86-96e8-3d458ac3750${index}`,
  attemptStatus: 'running',
}) satisfies UnsettledPublicationWorkflow;

it('reports a family whose scan loses its connection while the others reconcile', async () => {
  const severed = new DrizzleQueryError('rollback', [], new Error('Connection terminated unexpectedly'));
  mocks.publicationList.mockRejectedValueOnce(severed);
  mocks.validationList.mockResolvedValueOnce([{
    validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37105',
    status: 'running',
    deadlineAt: new Date('2099-01-01'),
  }]);
  const get = vi.fn(async () => ({ status: async () => ({ status: 'errored' }) }));

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_VALIDATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv, unlimited);

  expect(mocks.validationSettle).toHaveBeenCalledOnce();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(severed, expect.objectContaining({
    subsystem: 'publication', operation: 'list_unsettled_workflow_executions',
  }));
});

it('settles nothing whose status read the pass budget outlasted and reports it with the rest', async () => {
  const budget = new AbortController();
  const listed = [publicationAt(1), publicationAt(2), publicationAt(3)];
  mocks.publicationList.mockResolvedValueOnce(listed);
  const get = vi.fn(async () => {
    // The first status read answers only after the pass budget ended.
    budget.abort();
    return { status: async () => ({ status: 'errored' }) };
  });

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PUBLICATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv, budget.signal);

  expect(get).toHaveBeenCalledOnce();
  expect(mocks.publicationSettle).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
    level: 'warning',
    subsystem: 'publication',
    operation: 'reconcile_workflow_budget',
    errorProjection: expect.objectContaining({ counters: { pendingItems: 3 } }),
  }));
});

it('stops waiting for a status read that outlasts the pass budget and starts nothing after it', async () => {
  const budget = new AbortController();
  mocks.validationList.mockResolvedValueOnce([{
    validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37106',
    status: 'queued',
    deadlineAt: new Date('2099-01-01'),
  }]);
  const create = vi.fn(async () => undefined);
  const get = vi.fn(() => {
    // The status read never answers; the pass budget ends while it waits.
    budget.abort();
    return new Promise<never>(() => {});
  });

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_VALIDATION_WORKFLOW: { get, create },
  } as unknown as CloudflareEnv, budget.signal);

  expect(create).not.toHaveBeenCalled();
  expect(mocks.validationPending).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
    subsystem: 'validation',
    operation: 'reconcile_workflow_budget',
    errorProjection: expect.objectContaining({ counters: { pendingItems: 1 } }),
  }));
});

it('starts an unsent committed validation only while it is still pending', async () => {
  const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
  const candidate = {
    validationRunId,
    status: 'queued',
    deadlineAt: new Date('2099-01-01'),
  } satisfies UnsettledValidationRun;
  const create = vi.fn(async () => undefined);
  const bindings = {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_VALIDATION_WORKFLOW: {
      async get() { throw new Error('instance does not exist'); },
      create,
    },
  } as unknown as CloudflareEnv;

  mocks.validationList.mockResolvedValueOnce([candidate]);
  await reconcileWorkshopWorkflows(bindings, unlimited);
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: `validation-${validationRunId}`,
  }));

  mocks.validationList.mockResolvedValueOnce([candidate]);
  mocks.validationPending.mockResolvedValueOnce(false);
  await reconcileWorkshopWorkflows(bindings, unlimited);
  expect(create).toHaveBeenCalledTimes(1);
  expect(mocks.validationSettle).not.toHaveBeenCalled();
});

it('reads no Workflow status for a validation run its deadline settled', async () => {
  const expired = {
    validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    status: 'running',
    deadlineAt: new Date('2000-01-01'),
  } satisfies UnsettledValidationRun;
  const get = vi.fn(async () => ({ status: async () => ({ status: 'errored' }) }));
  mocks.validationList.mockResolvedValueOnce([expired]);
  mocks.validationSettleExpired.mockResolvedValueOnce(true);
  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_VALIDATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv, unlimited);
  expect(mocks.validationSettleExpired).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(expired));
  expect(get).not.toHaveBeenCalled();
  expect(mocks.validationSettle).not.toHaveBeenCalled();
});

it('settles an errored publication but leaves a running Workflow alone', async () => {
  const unsettled = {
    releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
    attemptStatus: 'running',
  } satisfies UnsettledPublicationWorkflow;
  const running = { ...unsettled, attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37109' };
  mocks.publicationList.mockResolvedValueOnce([unsettled, running]);
  const get = async (id: string) => ({
    status: async () => ({ status: id === `publication-${running.attemptId}` ? 'running' : 'errored' }),
  });
  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PUBLICATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv, unlimited);
  expect(mocks.publicationSettle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(unsettled));
});

it('settles a running Script Review attempt past its deadline even when its instance is gone', async () => {
  const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
  const expired = {
    attemptId,
    status: 'running',
    startedAt: new Date('2020-01-01'),
    createdAt: new Date('2020-01-01'),
  } satisfies ScriptReviewUnsettledRun;
  mocks.scriptReviewList.mockResolvedValueOnce([expired]);
  mocks.scriptReviewSettleExpired.mockResolvedValueOnce({ settled: true });
  const get = vi.fn(async () => { throw new Error('instance does not exist'); });

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_SCRIPT_REVIEW_WORKFLOW: { get },
  } as unknown as CloudflareEnv, unlimited);

  expect(mocks.scriptReviewSettleExpired).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(expired));
  expect(mocks.releaseReview).toHaveBeenCalledOnce();
  expect(get).not.toHaveBeenCalled();
  expect(mocks.scriptReviewSettle).not.toHaveBeenCalled();
});

it('releases no Script Review Agent for a run that settled before its deadline did', async () => {
  const expired = {
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37202',
    status: 'running',
    startedAt: new Date('2020-01-01'),
    createdAt: new Date('2020-01-01'),
  } satisfies ScriptReviewUnsettledRun;
  mocks.scriptReviewList.mockResolvedValueOnce([expired]);
  mocks.scriptReviewSettleExpired.mockResolvedValueOnce({ settled: false });
  const get = vi.fn(async () => ({ status: async () => ({ status: 'errored' }) }));

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_SCRIPT_REVIEW_WORKFLOW: { get },
  } as unknown as CloudflareEnv, unlimited);

  expect(mocks.releaseReview).not.toHaveBeenCalled();
  expect(get).not.toHaveBeenCalled();
  expect(mocks.scriptReviewSettle).not.toHaveBeenCalled();
});

const wikiRunId = '019b1022-8a8e-7a86-96e8-3d458ac37301';
const inactiveSince = new Date('2020-01-01');
const wikiSettlements = () => mocks.wikiFailPending.mock.calls.map(([, settlement]) => settlement);

function wikiBindings(readStatus: (id: string) => Promise<string>, usage: unknown = null) {
  const release = vi.fn(async (_name: string) => {});
  const claimUsage = vi.fn(async (_name: string, _reporter: string) => usage);
  const env = {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_WIKI_GENERATION_WORKFLOW: {
      get: async (id: string) => ({ status: async () => ({ status: await readStatus(id) }) }),
    },
    WORKSHOP_WIKI_SUMMARY_AGENT: {
      getByName: (name: string) => ({
        releaseGeneration: () => release(name),
        claimUsageReport: (reporter: string) => claimUsage(name, reporter),
      }),
    },
  } as unknown as CloudflareEnv;
  return { env, release, claimUsage };
}

it.each([
  { status: 'terminated', reason: 'interrupted', cutoff: undefined },
  { status: 'unknown', reason: 'not_started', cutoff: inactiveSince },
  { status: 'lookup failure', reason: 'not_started', cutoff: inactiveSince },
])('settles and releases a Wiki lane after $status', async ({ status, reason, cutoff }) => {
  mocks.wikiLanes.mockResolvedValueOnce([{ runId: wikiRunId, lane: 1, inactiveSince }]);
  const { env, release } = wikiBindings(async (id) => {
    if (id !== `wiki-generation-${wikiRunId}-1`) return 'running';
    if (status === 'lookup failure') throw new Error('instance missing');
    return status;
  });

  await reconcileWorkshopWorkflows(env, unlimited);

  expect(wikiSettlements()).toEqual([{ runId: wikiRunId, lane: 1, reason, inactiveSince: cutoff }]);
  expect(release).toHaveBeenCalledExactlyOnceWith(`${wikiRunId}-1`);
  // A recovery decided by a failed lookup keeps that failure on record.
  expect(mocks.report.mock.calls.map(([, { level, operation }]) => ({ level, operation }))).toEqual(
    status === 'lookup failure' ? [{ level: 'warning', operation: 'read_workflow_status' }] : [],
  );
});

it('reports what a lane it settled spent, once its Agent answers, before releasing the Agent', async () => {
  const usage = { inputTokens: 52_000, outputTokens: 1_300, modelSteps: 7 };
  mocks.wikiLanes.mockResolvedValueOnce([{ runId: wikiRunId, lane: 1 }]);
  const { env, release, claimUsage } = wikiBindings(async () => 'terminated', usage);
  const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);

  await reconcileWorkshopWorkflows(env, unlimited);

  expect(claimUsage).toHaveBeenCalledExactlyOnceWith(`${wikiRunId}-1`, 'reconciliation');
  expect(claimUsage).toHaveBeenCalledBefore(release);
  expect(info.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toContainEqual(expect.objectContaining({
    event: 'wiki.generation_lane', executionId: `wiki-generation-${wikiRunId}-1`, status: 'reconciled', reason: 'interrupted', usage,
  }));
  info.mockRestore();
});

it('leaves recent unknown and old active lanes alone, and releases only a lane it actually settled', async () => {
  mocks.wikiLanes.mockResolvedValueOnce([
    { runId: wikiRunId, lane: 0 },
    { runId: wikiRunId, lane: 1, inactiveSince },
    { runId: wikiRunId, lane: 2, inactiveSince },
    { runId: wikiRunId, lane: 3 },
  ]);
  const statuses = new Map([['0', 'unknown'], ['1', 'waiting'], ['2', 'complete']]);
  const missing = new Error('instance missing');
  const { env, release, claimUsage } = wikiBindings(async (id) => {
    const status = statuses.get(id.slice(-1));
    if (status === undefined) throw missing;
    return status;
  });
  mocks.wikiFailPending.mockResolvedValueOnce(false);

  await reconcileWorkshopWorkflows(env, unlimited);

  expect(wikiSettlements()).toEqual([{ runId: wikiRunId, lane: 2, reason: 'interrupted' }]);
  expect(release).not.toHaveBeenCalled();
  expect(claimUsage).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(missing, expect.objectContaining({
    executionId: `wiki-generation-${wikiRunId}-3`, operation: 'reconcile_workflow_execution',
  }));
});

it('reports the remaining Wiki lanes when a missing-instance lookup outlasts the pass budget', async () => {
  const budget = new AbortController();
  mocks.wikiLanes.mockResolvedValueOnce([0, 1].map((lane) => ({
    runId: wikiRunId, lane, inactiveSince,
  })));
  const { env, release } = wikiBindings(async () => {
    budget.abort();
    throw new Error('instance missing');
  });

  await reconcileWorkshopWorkflows(env, budget.signal);

  expect(mocks.wikiFailPending).not.toHaveBeenCalled();
  expect(release).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
    operation: 'reconcile_workflow_budget',
    errorProjection: expect.objectContaining({ classification: 'wiki_generation', counters: { pendingItems: 2 } }),
  }));
});
