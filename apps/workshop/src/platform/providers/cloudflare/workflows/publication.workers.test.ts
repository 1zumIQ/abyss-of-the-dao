import { NonRetryableError } from 'cloudflare:workflows';
import { afterEach, expect, it, vi } from 'vitest';

import {
  publicationWorkflowInputCodec,
} from '@daoyuan/publication/domain';
import { WorkshopReleasePublicationWorkflow } from '@/platform/providers/cloudflare/workflows/publication';
import type {
  PublicationStepRequest,
  PublicationStepResult,
} from '@/platform/providers/cloudflare/workflows/publication-steps';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestAssetObjectIds,
  publicationWorkflowTestInput,
  publicationWorkflowTestRegistryRequestId,
  publicationWorkflowTestRetryableFailure,
} from '../../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../../tooling/testing/workflow-step-service';
const { publishRegistryMessage } = vi.hoisted(() => ({
  publishRegistryMessage: vi.fn<(message: { kind: string; requestId: string }) => Promise<void>>(),
}));
vi.mock('@/platform/registry/metadata-queue-publisher', () => ({
  publishWorkshopRegistryMetadataQueueMessage: publishRegistryMessage,
}));

const instanceId = `publication-${publicationWorkflowTestInput.attemptId}`;

function createWorkflow(context = createWorkflowEntrypointTestContext()) {
  return new WorkshopReleasePublicationWorkflow(
    context,
    {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    } as unknown as CloudflareEnv,
  );
}

/** The loopback step entrypoint as the test context provides it. */
function stepEntrypointOf(context: ExecutionContext) {
  return context.exports.WorkshopPublicationStepEntrypoint as unknown as {
    runStep(request: PublicationStepRequest): Promise<PublicationStepResult>;
  };
}

function createWorkflowEvent(
  overrides: Readonly<{ instanceId?: string }> = {},
) {
  return {
    payload: publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
    timestamp: new Date('2026-07-29T00:00:00.000Z'),
    instanceId: overrides.instanceId ?? instanceId,
    workflowName: 'daoyuan-workshop-test-publication',
  };
}

afterEach(() => {
  publishRegistryMessage.mockReset();
  resetWorkshopPublicationWorkflowStepService();
});

it('runs the named publication steps through the loopback entrypoint', async () => {
  installPublicationWorkflowTestContext();
  const context = createWorkflowEntrypointTestContext();
  const runStep = vi.spyOn(stepEntrypointOf(context), 'runStep');
  const harness = createRecordingWorkflowStep();

  const result = await createWorkflow(context).run(
    createWorkflowEvent(),
    harness.step,
  );

  expect(result).toMatchObject({
    schemaVersion: 2,
    data: { status: 'handed_off', registryRequestId: publicationWorkflowTestRegistryRequestId },
  });
  expect(harness.stepNames()).toEqual([
    'register publication attempt',
    'build publication artifact',
    'list publication assets',
    ...publicationWorkflowTestAssetObjectIds.map(
      (objectId) => `publish asset ${objectId}`,
    ),
    'prepare registry publication',
    'send publication to Registry Queue',
  ]);
  expect(runStep.mock.calls.map(([request]) => request.operation)).toEqual([
    'register_attempt',
    'build_artifact',
    'list_assets',
    ...publicationWorkflowTestAssetObjectIds.map(() => 'publish_asset'),
    'prepare_registry',
  ]);
  for (const [request] of runStep.mock.calls) {
    expect(request.identity).toEqual({
      executionId: instanceId,
      workItemId: publicationWorkflowTestInput.releasePublicationId,
    });
    expect(request.attempt).toBe(1);
  }
});

it('retries a step whose invocation fails before it returns', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installPublicationWorkflowTestContext();
  const context = createWorkflowEntrypointTestContext();
  // Each invocation the runtime ends rejects with an error of its own.
  const terminated = () => new Error('Worker exceeded CPU time limit.');
  const entrypoint = stepEntrypointOf(context);
  const runStep = entrypoint.runStep.bind(entrypoint);
  vi.spyOn(entrypoint, 'runStep').mockImplementation(async (request) => {
    if (request.operation === 'build_artifact' && request.attempt === 1) {
      throw terminated();
    }
    if (request.operation === 'prepare_registry') throw terminated();
    return runStep(request);
  });
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow(context).run(
    createWorkflowEvent(),
    harness.step,
  )).rejects.toThrow('Worker exceeded CPU time limit.');

  const buildCall = harness.calls.find(
    (call) => call.name === 'build publication artifact',
  );
  expect(buildCall).toMatchObject({ attempts: 2, delays: [1_000] });
  expect(service.buildAndPublishArtifact).toHaveBeenCalledOnce();
  const prepareCall = harness.calls.find(
    (call) => call.name === 'prepare registry publication',
  );
  expect(prepareCall).toMatchObject({ attempts: 4, delays: [1_000, 1_000, 1_000] });
  // The exhausted invocation failure is an error; those the step retried are warnings of the same run.
  expect(consoleWarn.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([1, 1, 2, 3].map((attempt) => (
    expect.objectContaining({
      operation: 'run_publication_workflow', executionId: instanceId, attempt, terminal: false,
    })
  )));
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    level: 'error',
    operation: 'run_publication_workflow',
    executionId: instanceId,
    attempt: 4,
    exception: { message: 'Worker exceeded CPU time limit.' },
  });
});

it('retries the same Queue handoff if its response is lost, without failing the publication', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { service, registryService } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();
  publishRegistryMessage.mockRejectedValueOnce(new Error('Queue response lost'));

  await expect(createWorkflow().run(createWorkflowEvent(), harness.step)).resolves.toMatchObject({
    data: { status: 'handed_off', registryRequestId: publicationWorkflowTestRegistryRequestId },
  });
  const message = { kind: 'request_committed', requestId: publicationWorkflowTestRegistryRequestId };
  expect(publishRegistryMessage.mock.calls).toEqual([[message], [message]]);
  expect(registryService.prepareRegistryPublication).toHaveBeenCalledOnce();
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
  expect(consoleWarn).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    stage: 'send_publication_to_registry_queue', attempt: 1, terminal: false,
  });
});

it('reports a Queue handoff once its retries are exhausted', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();
  publishRegistryMessage.mockImplementation(async () => { throw new Error('Queue unavailable'); });

  await expect(createWorkflow().run(createWorkflowEvent(), harness.step)).rejects.toThrow('Queue unavailable');
  expect(publishRegistryMessage).toHaveBeenCalledTimes(4);
  expect(consoleWarn).toHaveBeenCalledTimes(3);
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    level: 'error',
    operation: 'run_publication_workflow',
    executionId: instanceId,
    attempt: 4,
    exception: { message: 'Queue unavailable' },
  });
});

it('rejects a Workflow instance bound to a different publication attempt before any step', async () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  const rejection = createWorkflow().run(
    createWorkflowEvent({ instanceId: `publication-${publicationWorkflowTestInput.releasePublicationId}` }),
    harness.step,
  );

  await expect(rejection).rejects.toBeInstanceOf(NonRetryableError);
  expect(harness.stepNames()).toEqual([]);
  expect(service.registerAndClaimAttempt).not.toHaveBeenCalled();
  expect(JSON.parse(String(report.mock.calls[0]?.[0]))).toMatchObject({
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    exception: { name: 'NonRetryableError' },
  });
});

it('reports decoder issues without a work item ID when the durable payload is unreadable', async () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const harness = createRecordingWorkflowStep();
  const event = createWorkflowEvent();

  await expect(createWorkflow().run({
    ...event,
    payload: { ...event.payload, schemaVersion: event.payload.schemaVersion + 1 },
  }, harness.step)).rejects.toMatchObject({
    message: 'Publication Workflow durable boundary is invalid',
    cause: expect.objectContaining({ name: 'ZodError' }),
  });
  expect(harness.stepNames()).toEqual([]);
  expect(report).toHaveBeenCalledOnce();
  const record = JSON.parse(String(report.mock.calls[0]?.[0]));
  expect(record).toMatchObject({
    operation: 'run_publication_workflow',
    executionId: instanceId,
    exception: { cause: { name: 'ZodError' } },
  });
  expect(record).not.toHaveProperty('workItemId');
});

it('retries a retryable step failure with the classified delay', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const transientError = new Error('temporary artifact build failure');
  const { service, order } = installPublicationWorkflowTestContext();
  service.classifyFailure.mockReturnValue({
    failure: publicationWorkflowTestRetryableFailure.failure,
    retryAfterMs: 250,
  });
  service.buildAndPublishArtifact.mockImplementationOnce(async () => {
    order.push('build_artifact');
    throw transientError;
  });
  const harness = createRecordingWorkflowStep();

  const result = await createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  );

  expect(result).toMatchObject({
    schemaVersion: 2,
    data: { status: 'handed_off', registryRequestId: publicationWorkflowTestRegistryRequestId },
  });
  expect(service.buildAndPublishArtifact).toHaveBeenCalledTimes(2);
  const buildCall = harness.calls.find(
    (call) => call.name === 'build publication artifact',
  );
  expect(buildCall?.attempts).toBe(2);
  expect(buildCall?.delays).toEqual([250]);
  expect(service.classifyFailure).toHaveBeenCalledWith(
    'build_artifact',
    transientError,
  );
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'warning',
    subsystem: 'publication',
    operation: 'retry_build_artifact',
    retryable: true,
  });
});

it('bounds retries at three and records the classified failure', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service, order } = installPublicationWorkflowTestContext();
  // Each provider attempt observes its own exception.
  service.buildAndPublishArtifact.mockImplementation(async () => {
    order.push('build_artifact');
    throw new Error('persistent artifact build failure');
  });
  const harness = createRecordingWorkflowStep();

  const rejection = createWorkflow().run(createWorkflowEvent(), harness.step);

  await expect(rejection).rejects.toThrow(
    'Release publication failed safely',
  );
  expect(harness.stepNames()).toEqual([
    'register publication attempt',
    'build publication artifact',
    'record publication failure',
  ]);
  const buildCall = harness.calls.find(
    (call) => call.name === 'build publication artifact',
  );
  expect(buildCall?.attempts).toBe(4);
  expect(buildCall?.delays).toEqual([1_000, 1_000, 1_000]);
  expect(order).toEqual([
    'register_attempt',
    'build_artifact',
    'build_artifact',
    'build_artifact',
    'build_artifact',
    'record_execution_failure',
  ]);
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'warning',
    subsystem: 'publication',
    operation: 'retry_build_artifact',
  });
  expect(consoleWarn.mock.calls.map(([line]) => JSON.parse(String(line)).attempt))
    .toEqual([1, 2, 3, undefined]);
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'error',
    subsystem: 'publication',
    operation: 'fail_build_artifact',
    executionId: instanceId,
    attempt: 4,
    error: {
      kind: 'PublicationWorkflowOperationError',
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      phase: 'build_artifact',
    },
  });
  expect(JSON.parse(String(consoleWarn.mock.calls.at(-1)?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'warning',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    error: {
      kind: 'PublicationWorkflowTerminalError',
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'infrastructure',
      phase: 'build_artifact',
      retryable: true,
    },
  });
});
