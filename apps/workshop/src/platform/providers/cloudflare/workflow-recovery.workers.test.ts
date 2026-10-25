import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  publicationHead: vi.fn(),
  claimPublication: vi.fn(),
  validationRuns: vi.fn(),
  claimValidation: vi.fn(),
  observeValidation: vi.fn(),
  settleValidation: vi.fn(),
  report: vi.fn(),
}));

vi.mock('@/modules/publication/server/expired-workflow-recovery', () => ({
  createWorkshopPublicationRecoveryService: () => ({
    readExpiredHead: mocks.publicationHead,
    claimExpired: mocks.claimPublication,
  }),
}));
vi.mock('@/modules/validation/server/recovery', () => ({
  createWorkshopValidationRecoveryService: () => ({
    listExpiredValidationWorkflowRuns: mocks.validationRuns,
    claimExpiredValidationWorkflowRun: mocks.claimValidation,
    observeExpiredValidationWorkflowRun: mocks.observeValidation,
    settleExhaustedValidationWorkflowRun: mocks.settleValidation,
  }),
}));
vi.mock('@daoyuan/workshop-observability/server', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { recoverWorkshopExpiredWorkflows } from './workflow-recovery';

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';

function workflowBinding(status: string) {
  const restart = vi.fn(async () => undefined);
  return {
    binding: {
      get: vi.fn(async () => ({
        status: async () => ({ status }),
        restart,
      })),
    } as unknown as Workflow,
    restart,
  };
}

function environment(publication: Workflow, validation: Workflow) {
  return {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PUBLICATION_WORKFLOW: publication,
    WORKSHOP_VALIDATION_WORKFLOW: validation,
  } as CloudflareEnv;
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.publicationHead.mockResolvedValue(null);
  mocks.validationRuns.mockResolvedValue([]);
});

it('restarts the exact errored publication after its durable recovery claim', async () => {
  const candidate = {
    kind: 'eligible',
    requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
  };
  mocks.publicationHead.mockResolvedValue(candidate);
  mocks.claimPublication.mockResolvedValue('claimed');
  const publication = workflowBinding('errored');
  const validation = workflowBinding('running');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ));

  expect(mocks.claimPublication).toHaveBeenCalledWith(candidate);
  expect(publication.restart).toHaveBeenCalledOnce();
  expect(validation.restart).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
    level: 'warning',
    boundary: 'scheduled',
    subsystem: 'publication',
    operation: 'recover_registry_head_restarted',
    retryable: true,
    workItemId: candidate.requestId,
    executionId: candidate.workflowRunId,
  });
});

it('leaves active work alone and settles an exhausted validation through its owner', async () => {
  mocks.publicationHead.mockResolvedValue({
    kind: 'eligible',
    requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
  });
  const validationCandidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([validationCandidate]);
  mocks.claimValidation.mockResolvedValue({
    ...validationCandidate,
    kind: 'settle_exhausted',
  });
  mocks.settleValidation.mockResolvedValue({ kind: 'settled' });
  const publication = workflowBinding('running');
  const validation = workflowBinding('errored');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ));

  expect(mocks.claimPublication).not.toHaveBeenCalled();
  expect(publication.restart).not.toHaveBeenCalled();
  expect(mocks.claimValidation).toHaveBeenCalledWith(validationCandidate);
  expect(mocks.settleValidation).toHaveBeenCalledOnce();
  expect(validation.restart).not.toHaveBeenCalled();
});

it('observes an active overdue validation so later runs can enter the bounded scan', async () => {
  const candidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([candidate]);
  mocks.observeValidation.mockResolvedValue('observed');
  const publication = workflowBinding('running');
  const validation = workflowBinding('waiting');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ));

  expect(mocks.observeValidation).toHaveBeenCalledWith(candidate);
  expect(mocks.claimValidation).not.toHaveBeenCalled();
  expect(validation.restart).not.toHaveBeenCalled();
});

it('identifies the overdue validation when its Workflow state requires investigation', async () => {
  const candidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([candidate]);
  mocks.observeValidation.mockResolvedValue('observed');
  const publication = workflowBinding('running');
  const validation = workflowBinding('unknown');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ));

  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      operation: 'recover_validation_provider_mismatch',
      workItemId: validationRunId,
      executionId: candidate.workflowRunId,
    }),
  );
  expect(mocks.report.mock.calls[0]![1]).not.toHaveProperty('requestId');
});

it('continues to the next validation after a provider status failure', async () => {
  const nextRunId = '019b1022-8a8e-7a86-96e8-3d458ac37108';
  const first = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  const second = {
    validationRunId: nextRunId,
    workflowRunId: `validation-${nextRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([first, second]);
  mocks.observeValidation.mockResolvedValue('observed');
  mocks.claimValidation.mockImplementation(async (candidate) => ({
    ...candidate,
    kind: 'restart',
  }));
  const publication = workflowBinding('running');
  const validation = workflowBinding('errored');
  vi.mocked(validation.binding.get).mockRejectedValueOnce(new Error('Provider unavailable'));

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ));

  expect(mocks.observeValidation).toHaveBeenCalledWith(first);
  expect(mocks.claimValidation).toHaveBeenCalledWith(second);
  expect(validation.restart).toHaveBeenCalledOnce();
  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      operation: 'recover_validation_instance',
      workItemId: validationRunId,
      executionId: first.workflowRunId,
    }),
  );
  // The restart is a recovery outcome of the second run, not a new failure.
  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      level: 'warning',
      operation: 'recover_validation_restarted',
      workItemId: nextRunId,
      executionId: second.workflowRunId,
    }),
  );
});
