import { afterEach, expect, it, vi } from 'vitest';

import {
  validationExecutionWorkflowInputCodec,
} from '@/modules/validation/domain';
import {
  WorkshopValidationWorkflow,
} from '@/platform/providers/cloudflare/workflows/validation';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';
import {
  installValidationWorkflowTestContext,
  validationWorkflowTestRunId,
  validationWorkflowTestTerminalRun,
} from '../../../../../tooling/testing/validation-workflow-fixture';
import {
  resetWorkshopValidationWorkflowStepService,
} from '../../../../../tooling/testing/workflow-step-service';

const instanceId = 'wf-validation-workers-test';

function createWorkflowEvent() {
  return {
    payload: validationExecutionWorkflowInputCodec.encode({
      validationRunId: validationWorkflowTestRunId,
    }),
    timestamp: new Date('2026-07-29T00:00:00.000Z'),
    instanceId,
    workflowName: 'daoyuan-workshop-test-validation',
  };
}

afterEach(() => {
  resetWorkshopValidationWorkflowStepService();
});

it('settles the validation run in a single execute step', async () => {
  const { service, order } = installValidationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  const result = await workflow.run(createWorkflowEvent(), harness.step);

  expect(result).toEqual({
    schemaVersion: 1,
    data: {
      validationRunId: validationWorkflowTestRunId,
      status: validationWorkflowTestTerminalRun.status,
    },
  });
  expect(harness.stepNames()).toEqual(['execute validation run']);
  expect(order).toEqual(['execute']);
  expect(service.executeValidationAttempt).toHaveBeenCalledTimes(1);
  expect(service.executeValidationAttempt).toHaveBeenCalledWith(
    validationWorkflowTestRunId,
    instanceId,
  );
  expect(service.settleValidationRun).not.toHaveBeenCalled();
});

it('bounds execute retries at two and settles the run afterwards', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { service, order } = installValidationWorkflowTestContext();
  service.executeValidationAttempt.mockImplementation(async () => {
    order.push('execute');
    return {
      kind: 'busy' as const,
      run: validationWorkflowTestTerminalRun,
      retryAfterSeconds: 7,
    };
  });
  const harness = createRecordingWorkflowStep();
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  const result = await workflow.run(createWorkflowEvent(), harness.step);

  expect(result).toEqual({
    schemaVersion: 1,
    data: {
      validationRunId: validationWorkflowTestRunId,
      status: validationWorkflowTestTerminalRun.status,
    },
  });
  expect(harness.stepNames()).toEqual([
    'execute validation run',
    'settle validation run',
  ]);
  expect(order).toEqual(['execute', 'execute', 'execute', 'settle']);
  const [executeCall, settleCall] = harness.calls;
  expect(executeCall?.attempts).toBe(3);
  expect(executeCall?.delays).toEqual([7_000, 7_000]);
  expect(settleCall?.attempts).toBe(1);
  expect(settleCall?.delays).toEqual([]);
  expect(service.executeValidationAttempt).toHaveBeenCalledTimes(3);
  expect(service.settleValidationRun).toHaveBeenCalledTimes(1);
  expect(service.settleValidationRun).toHaveBeenCalledWith(
    validationWorkflowTestRunId,
    instanceId,
  );
  expect(consoleWarn).toHaveBeenCalledTimes(3);
  for (const [serialized] of consoleWarn.mock.calls) {
    expect(JSON.parse(String(serialized))).toMatchObject({
      event: 'workshop.failure',
      level: 'warning',
      subsystem: 'validation',
      operation: 'retry_execute_validation',
      retryable: true,
    });
  }
});
