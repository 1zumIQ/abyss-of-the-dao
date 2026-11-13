import { beforeEach, expect, it, vi } from 'vitest';

import type { UnsettledPublicationWorkflow } from '@daoyuan/publication/server/workflow-reconciliation';
import type { ScriptReviewUnsettledRun } from '@daoyuan/script-review/server/execution-recovery';
import type { UnsettledValidationRun } from '@daoyuan/validation/server/workflow-start';

import { reconcileWorkshopWorkflows } from './workflow-reconciliation';

const mocks = vi.hoisted(() => ({
  validationList: vi.fn<() => Promise<readonly UnsettledValidationRun[]>>(async () => []),
  validationPending: vi.fn<() => Promise<boolean>>(async () => true),
  validationSettle: vi.fn(async () => true),
  publicationList: vi.fn<() => Promise<readonly UnsettledPublicationWorkflow[]>>(async () => []),
  publicationSettle: vi.fn(async () => 'settled'),
  scriptReviewList: vi.fn<() => Promise<readonly ScriptReviewUnsettledRun[]>>(async () => []),
  scriptReviewSettle: vi.fn<(run: ScriptReviewUnsettledRun) => Promise<boolean>>(async () => true),
}));

vi.mock('@daoyuan/publication/server/workflow-reconciliation', () => ({
  createWorkshopPublicationReconciliationService: () => ({
    listUnsettled: mocks.publicationList,
    settleTerminal: mocks.publicationSettle,
  }),
}));
vi.mock('@daoyuan/validation/server/workflow-start', () => ({
  createWorkshopValidationReconciler: () => ({
    listUnsettled: mocks.validationList,
    settleTerminal: mocks.validationSettle,
  }),
  isValidationWorkflowStartPending: mocks.validationPending,
}));
vi.mock('@daoyuan/script-review/server/execution-recovery', () => ({
  createScriptReviewExecutionRecovery: () => ({
    listUnsettledRuns: mocks.scriptReviewList,
    settleAbandonedRun: mocks.scriptReviewSettle,
  }),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

it('starts an unsent committed validation only while it is still pending', async () => {
  const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
  const candidate = {
    validationRunId,
    status: 'queued',
    workflowRunId: null,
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
  await reconcileWorkshopWorkflows(bindings);
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: `validation-${validationRunId}`,
  }));

  mocks.validationList.mockResolvedValueOnce([candidate]);
  mocks.validationPending.mockResolvedValueOnce(false);
  await reconcileWorkshopWorkflows(bindings);
  expect(create).toHaveBeenCalledTimes(1);
  expect(mocks.validationSettle).not.toHaveBeenCalled();
});

it('settles an errored publication but leaves a running Workflow alone', async () => {
  const unsettled = {
    releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
    attemptStatus: 'running',
    workflowRunId: 'publication-019b1022-8a8e-7a86-96e8-3d458ac37102',
  } satisfies UnsettledPublicationWorkflow;
  const running = {
    ...unsettled,
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37109',
    workflowRunId: 'publication-019b1022-8a8e-7a86-96e8-3d458ac37109',
  };
  mocks.publicationList.mockResolvedValueOnce([unsettled, running]);
  const get = async (id: string) => ({
    status: async () => ({ status: id === running.workflowRunId ? 'running' : 'errored' }),
  });
  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PUBLICATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv);
  expect(mocks.publicationSettle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(unsettled));
});

it('settles a running Script Review attempt past its deadline even when its instance is gone', async () => {
  const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37201';
  mocks.scriptReviewList.mockResolvedValueOnce([{ attemptId, status: 'running', deadlineAt: new Date('2020-01-01') }]);
  mocks.scriptReviewSettle.mockResolvedValueOnce(false);
  const get = vi.fn(async () => { throw new Error('instance does not exist'); });

  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_SCRIPT_REVIEW_WORKFLOW: { get },
  } as unknown as CloudflareEnv);

  expect(mocks.scriptReviewSettle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ attemptId }));
  expect(get).not.toHaveBeenCalled();
});
