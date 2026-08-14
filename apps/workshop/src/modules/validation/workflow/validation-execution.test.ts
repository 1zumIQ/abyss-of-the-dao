import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
} from '@/modules/validation/domain';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const input = validationExecutionWorkflowInputCodec.encode({ validationRunId });

const {
  executeValidationRunStep,
  reportValidationWorkflowTerminalFailureStep,
  settleValidationRunStep,
} = vi.hoisted(() => ({
  executeValidationRunStep: vi.fn<
    (...arguments_: unknown[]) => Promise<unknown>
  >(),
  settleValidationRunStep: vi.fn<
    (...arguments_: unknown[]) => Promise<unknown>
  >(),
  reportValidationWorkflowTerminalFailureStep: vi.fn(
    async (..._arguments: unknown[]): Promise<boolean> => true,
  ),
}));

vi.mock('workflow', () => ({
  FatalError: class FatalError extends Error {},
}));

vi.mock('./steps', () => ({
  executeValidationRunStep,
  reportValidationWorkflowTerminalFailureStep,
  settleValidationRunStep,
}));

let validationExecutionWorkflow: typeof import(
  './validation-execution'
).validationExecutionWorkflow;

beforeAll(async () => {
  ({ validationExecutionWorkflow } = await import('./validation-execution'));
});

beforeEach(() => {
  executeValidationRunStep.mockReset();
  settleValidationRunStep.mockReset();
  reportValidationWorkflowTerminalFailureStep.mockReset();
  reportValidationWorkflowTerminalFailureStep.mockResolvedValue(true);
});

describe('validation durable Workflow orchestration', () => {
  it('returns the current terminal envelope without running settlement', async () => {
    const result = validationExecutionWorkflowResultCodec.encode({
      validationRunId,
      status: 'completed',
    });
    executeValidationRunStep.mockResolvedValue(result);

    await expect(validationExecutionWorkflow(input)).resolves.toEqual(result);
    expect(executeValidationRunStep).toHaveBeenCalledWith(input);
    expect(settleValidationRunStep).not.toHaveBeenCalled();
  });

  it('durably settles the run after execution step retries are exhausted', async () => {
    const result = validationExecutionWorkflowResultCodec.encode({
      validationRunId,
      status: 'failed',
    });
    executeValidationRunStep.mockRejectedValue(new Error('retry budget exhausted'));
    settleValidationRunStep.mockResolvedValue(result);

    await expect(validationExecutionWorkflow(input)).resolves.toEqual(result);
    expect(settleValidationRunStep).toHaveBeenCalledWith(input);
  });

  it('fails closed before invoking steps for an unknown future input', async () => {
    await expect(validationExecutionWorkflow({
      schemaVersion: 2,
      data: { validationRunId },
    })).rejects.toThrow('durable boundary is invalid');
    expect(executeValidationRunStep).not.toHaveBeenCalled();
    expect(settleValidationRunStep).not.toHaveBeenCalled();
    expect(reportValidationWorkflowTerminalFailureStep)
      .toHaveBeenCalledExactlyOnceWith({ kind: 'UnknownFailure' });
  });
});
