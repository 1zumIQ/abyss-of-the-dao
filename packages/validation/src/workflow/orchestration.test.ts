import { expect, it, vi } from 'vitest';

import { validationExecutionWorkflowResultCodec } from '@daoyuan/validation/domain';

import { runValidationWorkflow } from './orchestration';

const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';

it('skips settlement when the execution is obsolete', async () => {
  const settle = vi.fn();
  await expect(runValidationWorkflow({
    execute: async () => null,
    settle,
  })).resolves.toBeNull();
  expect(settle).not.toHaveBeenCalled();
});

it('falls back to settlement when a replayed execute result cannot be decoded', async () => {
  const result = validationExecutionWorkflowResultCodec.encode({
    validationRunId,
    status: 'failed',
  });
  await expect(runValidationWorkflow({
    execute: async () => ({ ...result, schemaVersion: result.schemaVersion + 1 }),
    settle: async () => result,
  })).resolves.toEqual(result);
});
