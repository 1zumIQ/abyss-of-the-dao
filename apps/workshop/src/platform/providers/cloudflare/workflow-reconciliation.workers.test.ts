import { beforeEach, expect, it, vi } from 'vitest';

import type { UnsettledPublicationWorkflow } from '@daoyuan/publication/server/workflow-reconciliation';
import type { UnsettledValidationRun } from '@daoyuan/validation/server/workflow-start';

import { reconcileWorkshopWorkflows } from './workflow-reconciliation';

const mocks = vi.hoisted(() => ({
  validationList: vi.fn<() => Promise<readonly UnsettledValidationRun[]>>(async () => []),
  validationPending: vi.fn<() => Promise<boolean>>(async () => true),
  validationSettleExpired: vi.fn<() => Promise<boolean>>(async () => false),
  validationSettle: vi.fn(async () => true),
  publicationList: vi.fn<() => Promise<readonly UnsettledPublicationWorkflow[]>>(async () => []),
  publicationSettle: vi.fn(async () => 'settled'),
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
    settleExpired: mocks.validationSettleExpired,
    settleTerminal: mocks.validationSettle,
  }),
  isValidationWorkflowStartPending: mocks.validationPending,
}));
vi.mock('@daoyuan/script-review/server/execution-recovery', () => ({
  createScriptReviewExecutionRecovery: () => ({ listUnsettledRuns: async () => [] }),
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

it('reads no Workflow status for a validation run its deadline settled', async () => {
  const expired = {
    validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    status: 'running',
    workflowRunId: 'validation-019b1022-8a8e-7a86-96e8-3d458ac37104',
    deadlineAt: new Date('2000-01-01'),
  } satisfies UnsettledValidationRun;
  const get = vi.fn(async () => ({ status: async () => ({ status: 'errored' }) }));
  mocks.validationList.mockResolvedValueOnce([expired]);
  mocks.validationSettleExpired.mockResolvedValueOnce(true);
  await reconcileWorkshopWorkflows({
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_VALIDATION_WORKFLOW: { get },
  } as unknown as CloudflareEnv);
  expect(mocks.validationSettleExpired).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(expired));
  expect(get).not.toHaveBeenCalled();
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
