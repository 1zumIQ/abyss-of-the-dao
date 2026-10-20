import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';

import {
  runValidationWorkflow,
  type ValidationWorkflowSteps,
} from './orchestration';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const input = validationExecutionWorkflowInputCodec.encode({ validationRunId });

const steps = {
  fatal: vi.fn((message: string): never => {
    throw new Error(message);
  }),
  execute: vi.fn<(input: unknown) => Promise<ValidationExecutionWorkflowResultEnvelopeV1>>(),
  settle: vi.fn<(input: unknown) => Promise<ValidationExecutionWorkflowResultEnvelopeV1>>(),
} satisfies ValidationWorkflowSteps;

beforeEach(() => {
  for (const step of Object.values(steps)) step.mockReset();
});

describe('validation Workflow orchestration', () => {
  it('returns the current terminal envelope without running settlement', async () => {
    const result = validationExecutionWorkflowResultCodec.encode({
      validationRunId,
      status: 'completed',
    });
    steps.execute.mockResolvedValue(result);

    await expect(runValidationWorkflow(input, steps)).resolves.toEqual(result);
    expect(steps.execute).toHaveBeenCalledWith(input);
    expect(steps.settle).not.toHaveBeenCalled();
  });

  it('durably settles the run after execution step retries are exhausted', async () => {
    const result = validationExecutionWorkflowResultCodec.encode({
      validationRunId,
      status: 'failed',
    });
    steps.execute.mockRejectedValue(new Error('retry budget exhausted'));
    steps.settle.mockResolvedValue(result);

    await expect(runValidationWorkflow(input, steps)).resolves.toEqual(result);
    expect(steps.settle).toHaveBeenCalledWith(input);
  });

  it('fails closed before invoking steps for an unknown future input', async () => {
    await expect(runValidationWorkflow({
      schemaVersion: 2,
      data: { validationRunId },
    }, steps)).rejects.toThrow('durable boundary is invalid');
    expect(steps.fatal).toHaveBeenCalledOnce();
    expect(steps.execute).not.toHaveBeenCalled();
    expect(steps.settle).not.toHaveBeenCalled();
  });
});
