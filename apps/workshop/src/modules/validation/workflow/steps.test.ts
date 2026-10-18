import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
} from '@/modules/validation/domain';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789abf';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const workflowRunId = 'wrun_validation-step-test';
const input = validationExecutionWorkflowInputCodec.encode({ validationRunId });
const terminalRun = {
  validationRunId,
  snapshotId,
  draftId,
  revision: 7,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: 'test-v1',
  rulesetManifestHash: 'c'.repeat(64),
  staleReasons: [],
  isStale: false,
  status: 'failed' as const,
  queuedAt: '2026-07-18T00:00:00.000Z',
  startedAt: '2026-07-18T00:00:01.000Z',
  failedAt: '2026-07-18T00:00:02.000Z',
  report: {
    validationRunId,
    snapshotId,
    draftId,
    revision: 7,
    sourceDraftHash: 'd'.repeat(64),
    snapshotHash: 'a'.repeat(64),
    catalogHash: 'b'.repeat(64),
    rulesetVersion: 'test-v1',
    rulesetManifestHash: 'c'.repeat(64),
    status: 'failed' as const,
    failure: {
      code: 'rule_execution_timed_out' as const,
      message: 'Execution budget exhausted',
      retryable: false,
    },
  },
  canSubmit: false as const,
};
type StepAttemptResult =
  | Readonly<{ kind: 'settled'; run: typeof terminalRun }>
  | Readonly<{
    kind: 'busy' | 'retry';
    run: typeof terminalRun;
    retryAfterSeconds: number;
  }>;

const stepService = vi.hoisted(() => ({
  executeValidationAttempt: vi.fn<
    (validationRunId: string, workflowRunId: string) =>
    Promise<StepAttemptResult>
  >(),
  settleValidationRun: vi.fn<
    (validationRunId: string, workflowRunId: string) =>
    Promise<StepAttemptResult>
  >(),
}));

const { TestFatalError, TestRetryableError } = vi.hoisted(() => ({
  TestFatalError: class TestFatalError extends Error {},
  TestRetryableError: class TestRetryableError extends Error {
    constructor(
      message: string,
      readonly options: Readonly<{ retryAfter: number }>,
    ) {
      super(message);
    }
  },
}));

vi.mock('workflow', () => ({
  FatalError: TestFatalError,
  RetryableError: TestRetryableError,
  getWorkflowMetadata: () => ({ workflowRunId }),
}));

vi.mock('./step-service', () => ({
  getWorkshopValidationWorkflowStepService: () => stepService,
}));

let steps: typeof import('./steps');

beforeAll(async () => {
  steps = await import('./steps');
});

beforeEach(() => {
  stepService.executeValidationAttempt.mockReset();
  stepService.settleValidationRun.mockReset();
});

describe('validation Workflow durable step boundaries', () => {
  it('binds the Workflow run fence and returns a compact terminal result', async () => {
    stepService.executeValidationAttempt.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(steps.executeValidationRunStep(input)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.executeValidationAttempt).toHaveBeenCalledWith(
      validationRunId,
      workflowRunId,
    );
    expect(steps.executeValidationRunStep.maxRetries).toBe(2);
  });

  it.each(['busy', 'retry'] as const)(
    'turns a %s claim result into a bounded durable retry',
    async (kind) => {
      stepService.executeValidationAttempt.mockResolvedValue({
        kind,
        run: terminalRun,
        retryAfterSeconds: 7,
      });

      const rejection = steps.executeValidationRunStep(input);
      await expect(rejection).rejects.toBeInstanceOf(TestRetryableError);
      await expect(rejection).rejects.toMatchObject({
        options: { retryAfter: 7_000 },
      });
    },
  );

  it('uses the settlement service after orchestration retry exhaustion', async () => {
    stepService.settleValidationRun.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(steps.settleValidationRunStep(input)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.settleValidationRun).toHaveBeenCalledWith(
      validationRunId,
      workflowRunId,
    );
    expect(steps.settleValidationRunStep.maxRetries).toBe(2);
  });

  it('rejects malformed replay arguments before calling the service', async () => {
    await expect(steps.executeValidationRunStep({
      schemaVersion: 2,
      data: { validationRunId },
    })).rejects.toBeInstanceOf(TestFatalError);
    expect(stepService.executeValidationAttempt).not.toHaveBeenCalled();
  });
});
