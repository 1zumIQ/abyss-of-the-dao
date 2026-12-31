import { expect, it, vi } from 'vitest';

import { validationExecutionWorkflowResultCodec } from '@daoyuan/validation/domain';

import { runValidationWorkflow } from './orchestration';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';

it('skips settlement when the execution is obsolete', async () => {
  const settle = vi.fn();
  await expect(runValidationWorkflow({
    execute: async () => null,
    settle,
    reportInvalidResult: vi.fn(),
  })).resolves.toBeNull();
  expect(settle).not.toHaveBeenCalled();
});

it('reports an execute result it cannot decode, then settles', async () => {
  const reportInvalidResult = vi.fn();
  const result = validationExecutionWorkflowResultCodec.encode({
    validationRunId,
    status: 'failed',
  });
  await expect(runValidationWorkflow({
    execute: async () => ({ ...result, schemaVersion: result.schemaVersion + 1 }),
    settle: async () => result,
    reportInvalidResult,
  })).resolves.toEqual(result);
  expect(reportInvalidResult).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ reason: 'result-invalid', stage: 'execute', cause: expect.anything() }),
  );
});

it('settles a failed execute step without reporting it a second time', async () => {
  const reportInvalidResult = vi.fn();
  await expect(runValidationWorkflow({
    execute: async () => { throw new Error('reported by the step'); },
    settle: async () => null,
    reportInvalidResult,
  })).resolves.toBeNull();
  expect(reportInvalidResult).not.toHaveBeenCalled();
});
