import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
} from '@daoyuan/validation/domain';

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

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import {
  createValidationWorkflowOperations,
  ValidationWorkflowBoundaryError,
  ValidationWorkflowRetryError,
} from './operations';

const {
  executeValidationRunOperation,
  settleValidationRunOperation,
} = createValidationWorkflowOperations(() => stepService);

beforeEach(() => {
  stepService.executeValidationAttempt.mockReset();
  stepService.settleValidationRun.mockReset();
});

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
});

describe('validation Workflow durable operations', () => {
  it('binds the Workflow run fence and returns a compact terminal result', async () => {
    stepService.executeValidationAttempt.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(executeValidationRunOperation(input, workflowRunId, 1)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.executeValidationAttempt).toHaveBeenCalledWith(
      validationRunId,
      workflowRunId,
      1,
    );
  });

  it.each(['busy', 'retry'] as const)(
    'turns a %s claim result into a bounded durable retry',
    async (kind) => {
      stepService.executeValidationAttempt.mockResolvedValue({
        kind,
        run: terminalRun,
        retryAfterSeconds: 7,
      });

      const report = vi.fn();
      installWorkshopFailureReporter(report);

      const rejection = executeValidationRunOperation(input, workflowRunId, 2);
      await expect(rejection).rejects.toBeInstanceOf(ValidationWorkflowRetryError);
      await expect(rejection).rejects.toMatchObject({ retryAfterMs: 7_000 });
      expect(report).toHaveBeenCalledWith(
        expect.any(ValidationWorkflowRetryError),
        expect.objectContaining({
          level: 'warning',
          operation: 'retry_execute_validation',
          executionId: workflowRunId,
          workItemId: validationRunId,
          attempt: 2,
          errorProjection: expect.objectContaining({ reason: kind }),
        }),
        undefined,
      );
    },
  );

  it('uses the settlement service after orchestration retry exhaustion', async () => {
    stepService.settleValidationRun.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(settleValidationRunOperation(input, workflowRunId, 3)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.settleValidationRun).toHaveBeenCalledWith(
      validationRunId,
      workflowRunId,
      3,
    );
  });

  it('rejects malformed replay arguments before calling the service', async () => {
    const rejection = executeValidationRunOperation({
      schemaVersion: 2,
      data: { validationRunId },
    }, workflowRunId);
    await expect(rejection).rejects.toBeInstanceOf(ValidationWorkflowBoundaryError);
    // The decoder's issues survive the durable boundary as the cause.
    await expect(rejection).rejects.toMatchObject({ cause: expect.any(ZodError) });
    await expect(executeValidationRunOperation(input, ' non-canonical '))
      .rejects.toMatchObject({ cause: expect.any(ZodError) });
    expect(stepService.executeValidationAttempt).not.toHaveBeenCalled();
  });
});
