import { afterEach, expect, it, vi } from 'vitest';
import type { WorkflowStep } from 'cloudflare:workers';

import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';
import { cloudflareWorkflowInstanceId } from '@/platform/providers/cloudflare/workflow-instance-id';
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
import {
  recordWorkflowSentryEvents,
} from '../../../../../tooling/testing/workflow-sentry-transport';

const instanceId = cloudflareWorkflowInstanceId('validation', validationWorkflowTestRunId);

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
  expect(service.executeValidationAttempt).toHaveBeenCalledWith(
    validationWorkflowTestRunId,
    instanceId,
    1,
    false,
  );
  expect(service.settleValidationRun).not.toHaveBeenCalled();
});

/** The step attempts recorded as warnings, which the Workflow then tried again. */
function warnedAttempts(warn: Readonly<{ mock: Readonly<{ calls: readonly unknown[][] }> }>): unknown[] {
  return warn.mock.calls.map(([line]) => (JSON.parse(String(line)) as Record<string, unknown>).attempt);
}

it('retries a retryable execution twice and lets the final attempt settle it', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  const { service, order } = installValidationWorkflowTestContext();
  service.executeValidationAttempt.mockImplementation(async (
    _validationRunId,
    _executionId,
    _stepAttempt,
    finalAttempt,
  ) => {
    order.push('execute');
    return finalAttempt
      ? { kind: 'settled' as const, run: validationWorkflowTestTerminalRun }
      : { kind: 'retry' as const, cause: new Error('Entry content is unavailable') };
  });
  const harness = createRecordingWorkflowStep();
  const context = createWorkflowEntrypointTestContext();
  const waitUntil = vi.spyOn(context, 'waitUntil');
  const workflow = new WorkshopValidationWorkflow(
    context,
    environment as unknown as CloudflareEnv,
  );

  const result = await workflow.run(createWorkflowEvent(), harness.step);

  await Promise.all(waitUntil.mock.calls.map(([pending]) => pending));
  expect(events).toEqual([]);
  expect(result).toEqual({
    schemaVersion: 1,
    data: {
      validationRunId: validationWorkflowTestRunId,
      status: validationWorkflowTestTerminalRun.status,
    },
  });
  expect(harness.stepNames()).toEqual(['execute validation run']);
  expect(order).toEqual(['execute', 'execute', 'execute']);
  const [executeCall] = harness.calls;
  expect(executeCall?.attempts).toBe(3);
  expect(executeCall?.delays).toEqual([1_000, 1_000]);
  expect(service.executeValidationAttempt.mock.calls).toEqual([1, 2, 3].map(attempt => [
    validationWorkflowTestRunId,
    instanceId,
    attempt,
    attempt === 3,
  ]));
  expect(service.settleValidationRun).not.toHaveBeenCalled();
  expect(consoleWarn.mock.calls.map(([serialized]) => JSON.parse(String(serialized))))
    .toEqual([1, 2].map(attempt => expect.objectContaining({
      event: 'workshop.failure',
      level: 'warning',
      subsystem: 'validation',
      operation: 'run_validation_workflow',
      executionId: instanceId,
      workItemId: validationWorkflowTestRunId,
      attempt,
      terminal: false,
      error: expect.objectContaining({ kind: 'ValidationWorkflowRetryError' }),
    })));
});

it('captures a terminal execute failure once and settles the run', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  const { service, order } = installValidationWorkflowTestContext();
  service.executeValidationAttempt.mockImplementation(async () => { throw new Error('Database is unavailable'); });
  const harness = createRecordingWorkflowStep();
  const context = createWorkflowEntrypointTestContext();
  const waitUntil = vi.spyOn(context, 'waitUntil');
  const workflow = new WorkshopValidationWorkflow(
    context,
    environment as unknown as CloudflareEnv,
  );

  await expect(workflow.run(createWorkflowEvent(), harness.step)).resolves.toEqual({
    schemaVersion: 1,
    data: {
      validationRunId: validationWorkflowTestRunId,
      status: validationWorkflowTestTerminalRun.status,
    },
  });
  await Promise.all(waitUntil.mock.calls.map(([pending]) => pending));

  expect(harness.calls.map(call => [call.name, call.attempts])).toEqual([
    ['execute validation run', 3],
    ['settle validation run', 1],
  ]);
  expect(order).toEqual(['settle']);
  expect(service.settleValidationRun).toHaveBeenCalledWith(
    validationWorkflowTestRunId,
    instanceId,
    1,
    false,
  );
  expect(consoleError).toHaveBeenCalledOnce();
  const record = JSON.parse(String(consoleError.mock.calls[0]?.[0]));
  expect(record).toMatchObject({
    operation: 'run_validation_workflow',
    executionId: instanceId,
    workItemId: validationWorkflowTestRunId,
    attempt: 3,
    terminal: true,
    stage: 'execute_validation_run',
  });
  expect(warnedAttempts(consoleWarn)).toEqual([1, 2]);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    environment: 'preview',
    level: 'error',
    contexts: {
      workshop: {
        boundary: 'workflow',
        subsystem: 'validation',
        operation: 'run_validation_workflow',
        failureId: record.failureId,
      },
    },
  });
});

it('reports each terminal step failure once and adds no run-level record', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  const { service } = installValidationWorkflowTestContext();
  service.executeValidationAttempt.mockImplementation(async () => { throw new Error('Database is unavailable'); });
  service.settleValidationRun.mockImplementation(async () => { throw new Error('Database is unavailable'); });
  const harness = createRecordingWorkflowStep();
  // The runtime hands run() a copy of the step's final error, not the object.
  const serializingStep = new Proxy(harness.step, {
    get(target, property, receiver) {
      if (property !== 'do') return Reflect.get(target, property, receiver);
      return (async (...args: Parameters<WorkflowStep['do']>) => {
        try {
          return await (target.do as (...input: unknown[]) => Promise<unknown>)(...args);
        } catch (error) {
          const copy = new Error((error as Error).message);
          copy.name = (error as Error).name;
          throw copy;
        }
      }) as WorkflowStep['do'];
    },
  });
  const context = createWorkflowEntrypointTestContext();
  const waitUntil = vi.spyOn(context, 'waitUntil');
  const workflow = new WorkshopValidationWorkflow(
    context,
    environment as unknown as CloudflareEnv,
  );

  await expect(workflow.run(createWorkflowEvent(), serializingStep))
    .rejects.toThrow('Database is unavailable');
  await Promise.all(waitUntil.mock.calls.map(([pending]) => pending));

  expect(harness.calls.map(call => call.attempts)).toEqual([3, 3]);
  expect(events).toEqual([1, 2].map(() => expect.objectContaining({
    level: 'error',
    contexts: expect.objectContaining({
      workshop: expect.objectContaining({ operation: 'run_validation_workflow' }),
    }),
  })));
  expect(consoleError.mock.calls.map(([serialized]) => JSON.parse(String(serialized))))
    .toEqual([1, 2].map(() => expect.objectContaining({
      operation: 'run_validation_workflow',
      executionId: instanceId,
      workItemId: validationWorkflowTestRunId,
      attempt: 3,
    })));
  expect(warnedAttempts(consoleWarn)).toEqual([1, 2, 1, 2]);
});

it('rejects an instance ID that belongs to a different run before touching persistence', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installValidationWorkflowTestContext();
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  await expect(workflow.run(
    { ...createWorkflowEvent(), instanceId: 'validation-another-run' },
    createRecordingWorkflowStep().step,
  )).rejects.toThrow('Validation Workflow instance does not match its run');
  expect(service.executeValidationAttempt).not.toHaveBeenCalled();
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    executionId: 'validation-another-run',
    workItemId: validationWorkflowTestRunId,
    terminal: true,
    error: { kind: 'ValidationWorkflowRejected', reason: 'instance_mismatch' },
  });
});

it('keeps the decoder issues of an invalid durable Workflow payload', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installValidationWorkflowTestContext();
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  const rejection = workflow.run(
    { ...createWorkflowEvent(), payload: { schemaVersion: 1, data: { validationRunId: 7 } } },
    createRecordingWorkflowStep().step,
  );

  await expect(rejection).rejects.toMatchObject({
    message: 'Validation Workflow durable boundary is invalid',
    cause: expect.objectContaining({ name: 'ZodError' }),
  });
  expect(service.executeValidationAttempt).not.toHaveBeenCalled();
  expect(consoleError).toHaveBeenCalledOnce();
  const record = JSON.parse(String(consoleError.mock.calls[0]?.[0]));
  expect(record).toMatchObject({
    operation: 'run_validation_workflow',
    executionId: instanceId,
    terminal: true,
    error: { kind: 'ValidationWorkflowRejected', reason: 'input_invalid', classification: 'schema_validation' },
    exception: {
      cause: {
        name: 'ZodError',
        properties: { issues: [expect.objectContaining({ path: ['data', 'validationRunId'], code: 'invalid_type' })] },
      },
    },
  });
  expect(JSON.stringify(record)).not.toContain('_zod');
  // An unreadable payload has no run identity to report.
  expect(record).not.toHaveProperty('workItemId');
});

it('reports an invalid durable payload as its own Sentry issue, named by its reason', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  installValidationWorkflowTestContext();
  const context = createWorkflowEntrypointTestContext();
  const waitUntil = vi.spyOn(context, 'waitUntil');
  const workflow = new WorkshopValidationWorkflow(context, environment as unknown as CloudflareEnv);

  await expect(workflow.run(
    { ...createWorkflowEvent(), payload: { schemaVersion: 1, data: { validationRunId: 7 } } },
    createRecordingWorkflowStep().step,
  )).rejects.toThrow();
  await Promise.all(waitUntil.mock.calls.map(([pending]) => pending));

  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    fingerprint: ['workshop', 'validation', 'run_validation_workflow', 'input_invalid'],
    tags: { 'daoyuan.reason': 'input_invalid', 'workshop.reason': 'input_invalid' },
  });
  expect(JSON.stringify(events[0])).not.toContain('_zod');
});
