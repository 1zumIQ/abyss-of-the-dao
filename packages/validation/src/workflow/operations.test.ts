import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { validationExecutionWorkflowResultCodec } from '@daoyuan/validation/domain';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789abf';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const executionId = `validation-${validationRunId}`;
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
const stepService = vi.hoisted(() => ({
  executeValidationAttempt: vi.fn<ValidationWorkflowStepService['executeValidationAttempt']>(),
  settleValidationRun: vi.fn<ValidationWorkflowStepService['settleValidationRun']>(),
}));

import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import {
  createValidationWorkflowOperations,
  ValidationWorkflowRetryError,
  type ValidationWorkflowStepService,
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
  it('passes the step attempt and returns a compact terminal result', async () => {
    stepService.executeValidationAttempt.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(executeValidationRunOperation(validationRunId, executionId, 3, true)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.executeValidationAttempt).toHaveBeenCalledWith(
      validationRunId,
      executionId,
      3,
      true,
    );
  });

  it('hands a retryable execution failure to Workflow retries', async () => {
    stepService.executeValidationAttempt.mockResolvedValue({ kind: 'retry' });

    const report = vi.fn();
    installWorkshopFailureReporter(report);

    await expect(executeValidationRunOperation(validationRunId, executionId, 2, false))
      .rejects.toBeInstanceOf(ValidationWorkflowRetryError);
    expect(report).toHaveBeenCalledWith(
      expect.any(ValidationWorkflowRetryError),
      expect.objectContaining({
        operation: 'retry_execute_validation',
        executionId,
        workItemId: validationRunId,
        attempt: 2,
        retryable: true,
      }),
      undefined,
    );
  });

  it('completes an obsolete execution without reporting a failure', async () => {
    stepService.executeValidationAttempt.mockResolvedValue({ kind: 'obsolete' });
    await expect(executeValidationRunOperation(validationRunId, executionId, 1, false)).resolves.toBeNull();
  });

  it('uses the settlement service after orchestration retry exhaustion', async () => {
    stepService.settleValidationRun.mockResolvedValue({
      kind: 'settled',
      run: terminalRun,
    });

    await expect(settleValidationRunOperation(validationRunId, executionId, 3, true)).resolves.toEqual(
      validationExecutionWorkflowResultCodec.encode({
        validationRunId,
        status: 'failed',
      }),
    );
    expect(stepService.settleValidationRun).toHaveBeenCalledWith(
      validationRunId,
      executionId,
      3,
      true,
    );
  });
});
