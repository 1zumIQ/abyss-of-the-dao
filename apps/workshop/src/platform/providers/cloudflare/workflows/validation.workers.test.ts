import { afterEach, expect, it, vi } from 'vitest';
import type {
  WorkflowDelayFunction,
  WorkflowStep,
  WorkflowStepConfig,
  WorkflowStepContext,
  WorkflowSleepDuration,
} from 'cloudflare:workers';

import {
  validationExecutionWorkflowInputCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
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
import {
  recordWorkflowSentryEvents,
} from '../../../../../tooling/testing/workflow-sentry-transport';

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
    1,
  );
  expect(service.settleValidationRun).not.toHaveBeenCalled();
});

it('bounds execute retries at two and settles the run afterwards', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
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
  expect(harness.stepNames()).toEqual([
    'execute validation run',
    'settle validation run',
  ]);
  expect(order).toEqual(['execute', 'execute', 'execute', 'settle']);
  const [executeCall, settleCall] = harness.calls;
  expect(executeCall?.attempts).toBe(3);
  expect(executeCall?.delays).toEqual([46_000, 46_000]);
  expect(settleCall?.attempts).toBe(1);
  expect(settleCall?.delays).toEqual([]);
  expect(service.executeValidationAttempt).toHaveBeenCalledTimes(3);
  expect(service.settleValidationRun).toHaveBeenCalledTimes(1);
  expect(service.settleValidationRun).toHaveBeenCalledWith(
    validationWorkflowTestRunId,
    instanceId,
    1,
  );
  expect(consoleWarn).toHaveBeenCalledTimes(3);
  expect(consoleWarn.mock.calls.map(([serialized]) => JSON.parse(String(serialized))))
    .toEqual([1, 2, 3].map(attempt => expect.objectContaining({
      event: 'workshop.failure',
      level: 'warning',
      subsystem: 'validation',
      operation: 'retry_execute_validation',
      executionId: instanceId,
      workItemId: validationWorkflowTestRunId,
      attempt,
      retryable: true,
    })));
});

it('waits out a live claim after a transient database error even when Workflow serializes retry errors', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { service, order } = installValidationWorkflowTestContext();
  service.executeValidationAttempt.mockImplementationOnce(async () => {
    order.push('execute');
    throw new Error('database temporarily unavailable');
  }).mockImplementation(async () => {
    order.push('execute');
    return {
      kind: 'busy' as const,
      run: validationWorkflowTestTerminalRun,
      retryAfterSeconds: 46,
    };
  });
  service.settleValidationRun.mockImplementationOnce(async () => {
    order.push('settle');
    return {
      kind: 'busy' as const,
      run: validationWorkflowTestTerminalRun,
      retryAfterSeconds: 46,
    };
  }).mockImplementation(async () => {
    order.push('settle');
    return { kind: 'settled' as const, run: validationWorkflowTestTerminalRun };
  });
  const harness = createRecordingWorkflowStep();
  const serializeRetryError = ((
    name: string,
    config: WorkflowStepConfig,
    callback: (ctx: WorkflowStepContext<WorkflowSleepDuration>) =>
      Promise<ValidationExecutionWorkflowResultEnvelopeV1>,
  ) => harness.step.do(name, {
      ...config,
      retries: config.retries && {
        ...config.retries,
        delay: ({ ctx, error }: {
          ctx: WorkflowStepContext<WorkflowDelayFunction>;
          error: Error;
        }) => {
          const serialized = new Error(error.message);
          return typeof config.retries?.delay === 'function'
            ? config.retries.delay({ ctx, error: serialized })
            : config.retries?.delay ?? 1_000;
        },
      },
    }, callback)) as WorkflowStep['do'];
  const step = new Proxy(harness.step, {
    get(target, property, receiver) {
      return property === 'do'
        ? serializeRetryError
        : Reflect.get(target, property, receiver);
    },
  });
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  await expect(workflow.run(createWorkflowEvent(), step)).resolves.toEqual({
    schemaVersion: 1,
    data: {
      validationRunId: validationWorkflowTestRunId,
      status: 'failed',
    },
  });
  expect(order).toEqual(['execute', 'execute', 'execute', 'settle', 'settle']);
  expect(harness.calls[0]?.delays).toEqual([46_000, 46_000]);
  expect(harness.calls[1]?.delays).toEqual([46_000]);
  expect(consoleWarn).toHaveBeenCalledTimes(3);
});

it('captures the final owner failure when validation cannot settle after retries', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  const { service } = installValidationWorkflowTestContext();
  const busy = {
    kind: 'busy' as const,
    run: validationWorkflowTestTerminalRun,
    retryAfterSeconds: 46,
  };
  service.executeValidationAttempt.mockResolvedValue(busy);
  service.settleValidationRun.mockResolvedValue(busy);
  const harness = createRecordingWorkflowStep();
  const context = createWorkflowEntrypointTestContext();
  const waitUntil = vi.spyOn(context, 'waitUntil');
  const workflow = new WorkshopValidationWorkflow(
    context,
    environment as unknown as CloudflareEnv,
  );

  await expect(workflow.run(createWorkflowEvent(), harness.step)).rejects.toThrow();
  await Promise.all(waitUntil.mock.calls.map(([pending]) => pending));

  expect(harness.calls.map(call => call.attempts)).toEqual([3, 3]);
  expect(consoleWarn).toHaveBeenCalledTimes(6);
  expect(events).toHaveLength(1);
  expect(consoleError).toHaveBeenCalledTimes(1);
  expect(events[0]).toMatchObject({
    environment: 'preview',
    level: 'error',
    contexts: {
      workshop: {
        boundary: 'workflow',
        subsystem: 'validation',
        operation: 'run_validation_workflow',
        failureId: JSON.parse(String(consoleError.mock.calls[0]?.[0])).failureId,
      },
    },
  });
});

it('keeps one terminal error when Workflows serializes the reported step failure', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installValidationWorkflowTestContext();
  const busy = {
    kind: 'busy' as const,
    run: validationWorkflowTestTerminalRun,
    retryAfterSeconds: 46,
  };
  service.executeValidationAttempt.mockResolvedValue(busy);
  service.settleValidationRun.mockResolvedValue(busy);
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
  const workflow = new WorkshopValidationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );

  await expect(workflow.run(createWorkflowEvent(), serializingStep)).rejects.toThrow();

  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    operation: 'run_validation_workflow',
    executionId: instanceId,
    workItemId: validationWorkflowTestRunId,
    attempt: 3,
  });
  const runRecords = consoleWarn.mock.calls
    .map(([serialized]) => JSON.parse(String(serialized)))
    .filter(record => record.operation === 'run_validation_workflow');
  expect(runRecords).toEqual([expect.objectContaining({
    level: 'warning',
    executionId: instanceId,
    workItemId: validationWorkflowTestRunId,
  })]);
  expect(runRecords[0]).not.toHaveProperty('attempt');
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
    exception: { cause: { name: 'ZodError' } },
  });
  // An unreadable payload has no run identity to report.
  expect(record).not.toHaveProperty('workItemId');
});
