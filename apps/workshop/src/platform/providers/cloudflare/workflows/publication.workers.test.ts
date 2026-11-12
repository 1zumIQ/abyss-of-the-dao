import { NonRetryableError } from 'cloudflare:workflows';
import { afterEach, expect, it, vi } from 'vitest';

import {
  publicationWorkflowInputCodec,
} from '@daoyuan/publication/domain';
import { REGISTRY_CONSUMER_CACHE_REFRESH_HEADER } from '@daoyuan/registry/domain/consumer-cache-invalidation';
import {
  WorkshopReleasePublicationWorkflow,
  type PublicationStepRequest,
  type PublicationStepResult,
} from '@/platform/providers/cloudflare/workflows/publication';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestAssetObjectIds,
  publicationWorkflowTestInput,
  publicationWorkflowTestReleaseId,
  publicationWorkflowTestRegistryRequestId,
  publicationWorkflowTestRetryableFailure,
} from '../../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../../tooling/testing/workflow-step-service';
import {
  recordWorkflowSentryEvents,
} from '../../../../../tooling/testing/workflow-sentry-transport';
import {
  installVinextFetchHandlerStub,
  resetVinextFetchHandlerStub,
} from '../../../../../tooling/testing/vinext-fetch-handler-stub';

const wikiWork = vi.hoisted(() => ({ start: vi.fn(async () => undefined) }));
// The Wiki start reads PostgreSQL and bindings of its own; its tests are its module's.
vi.mock('@/platform/providers/cloudflare/wiki-generation', () => ({
  startWikiWorkAfterSourceEvent: wikiWork.start,
}));

const instanceId = 'wf-publication-workers-test';
const previewMaintenanceSecret =
  'cHJldmlldy1wdWJsaWNhdGlvbi1jYWNoZS1yZWZyZXNoLXNlY3JldA';
type FetchHandler = Parameters<typeof installVinextFetchHandlerStub>[0];
const registryQueueBusyFailure = Object.freeze({
  failure: Object.freeze({
    code: 'REGISTRY_PUBLICATION_QUEUE_BUSY',
    classification: 'infrastructure' as const,
    retryable: true,
    safeMessage: 'Registry publication is waiting for the current writer',
  }),
  retryAfterMs: 60_000,
});

function createWorkflow(
  environment: Readonly<Record<string, string>> = {},
  context = createWorkflowEntrypointTestContext(),
) {
  return new WorkshopReleasePublicationWorkflow(
    context,
    {
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_PREVIEW_MAINTENANCE_SECRET: previewMaintenanceSecret,
      ...environment,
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
  wikiWork.start.mockClear();
  resetVinextFetchHandlerStub();
  resetWorkshopPublicationWorkflowStepService();
});

it('executes the publication step sequence', async () => {
  const { order } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  const result = await createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  );

  expect(result).toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });
  expect(harness.stepNames()).toEqual([
    'register publication attempt',
    'build publication artifact',
    'list publication assets',
    ...publicationWorkflowTestAssetObjectIds.map(
      (objectId) => `publish asset ${objectId}`,
    ),
    'prepare registry publication',
    'seal registry snapshot',
    'commit registry snapshot',
    'refresh workshop consumer pages',
    'start wiki work',
  ]);
  expect(order).toEqual([
    'register_attempt',
    'build_artifact',
    'publish_assets',
    'publish_assets',
    'publish_assets',
    'prepare_registry_publication',
    'seal_registry_snapshot',
    'commit_registry_snapshot',
  ]);
  for (const call of harness.calls) {
    expect(call.attempts).toBe(1);
    expect(call.delays).toEqual([]);
  }
});

it('runs every publication step attempt in its own step invocation', async () => {
  installPublicationWorkflowTestContext();
  const context = createWorkflowEntrypointTestContext();
  const runStep = vi.spyOn(stepEntrypointOf(context), 'runStep');
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow({}, context).run(
    createWorkflowEvent(),
    harness.step,
  )).resolves.toMatchObject({ data: { status: 'succeeded' } });

  expect(runStep.mock.calls.map(([request]) => request.operation)).toEqual([
    'register_attempt',
    'build_artifact',
    'list_assets',
    ...publicationWorkflowTestAssetObjectIds.map(() => 'publish_asset'),
    'prepare_registry',
    'seal_registry',
    'commit_registry',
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
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { service } = installPublicationWorkflowTestContext();
  const context = createWorkflowEntrypointTestContext();
  const terminated = new Error('Worker exceeded CPU time limit.');
  const entrypoint = stepEntrypointOf(context);
  const runStep = entrypoint.runStep.bind(entrypoint);
  vi.spyOn(entrypoint, 'runStep').mockImplementation(async (request) => {
    if (request.operation === 'build_artifact' && request.attempt === 1) {
      throw terminated;
    }
    if (request.operation === 'prepare_registry') throw terminated;
    return runStep(request);
  });
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow({}, context).run(
    createWorkflowEvent(),
    harness.step,
  )).rejects.toBe(terminated);

  const buildCall = harness.calls.find(
    (call) => call.name === 'build publication artifact',
  );
  expect(buildCall).toMatchObject({ attempts: 2, delays: [1_000] });
  expect(service.buildAndPublishArtifact).toHaveBeenCalledOnce();
  const prepareCall = harness.calls.find(
    (call) => call.name === 'prepare registry publication',
  );
  expect(prepareCall).toMatchObject({ attempts: 4, delays: [1_000, 1_000, 1_000] });
  // Only the exhausted invocation failure is reported, with its step identity.
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    level: 'error',
    operation: 'run_publication_workflow',
    executionId: instanceId,
    attempt: 4,
    exception: { message: 'Worker exceeded CPU time limit.' },
  });
});

it('refreshes after a recovered publish even when changed is false', async () => {
  const fetch = vi.fn(async (_request: Request) => (
    new Response(null, { status: 204 })
  ));
  installVinextFetchHandlerStub(fetch);
  const { registryService } = installPublicationWorkflowTestContext();
  registryService.commitRegistrySnapshot.mockResolvedValue({
    releaseId: publicationWorkflowTestReleaseId,
    changed: false,
    recovery: 'recovered',
  });
  const harness = createRecordingWorkflowStep();

  const result = await createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  );

  expect(result).toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded', changed: false },
  });
  expect(fetch).toHaveBeenCalledOnce();
  const [request] = fetch.mock.calls[0] ?? [];
  expect(request).toBeInstanceOf(Request);
  expect(request?.method).toBe('GET');
  expect(request === undefined ? null : new URL(request.url).pathname).toBe(
    '/workshop/api/internal/maintenance/consumer-cache',
  );
  expect(request?.headers.get('authorization')).toBe(
    `Bearer ${previewMaintenanceSecret}`,
  );
  expect(request?.redirect).toBe('manual');
  expect(JSON.parse(request?.headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER) ?? 'null')).toEqual({
    schemaVersion: 1,
    data: { kind: 'requests', requestIds: [publicationWorkflowTestRegistryRequestId] },
  });
  expect(harness.stepNames().slice(-2)).toEqual([
    'refresh workshop consumer pages',
    'start wiki work',
  ]);
});

it('refreshes after failure recording recovers an already committed publish', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 204 }));
  installVinextFetchHandlerStub(fetch);
  const publishFailure = new Error('lost Registry publish response');
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { registryService } = installPublicationWorkflowTestContext();
  registryService.commitRegistrySnapshot.mockRejectedValue(publishFailure);
  registryService.classifyFailure.mockReturnValue({
    failure: {
      code: 'REGISTRY_POINTER_RESULT_AMBIGUOUS',
      classification: 'infrastructure',
      retryable: false,
      safeMessage: 'Registry publication outcome requires reconciliation',
    },
  });
  registryService.recordExecutionFailure.mockResolvedValue({
    status: 'recovered_succeeded',
    value: {
      releaseId: publicationWorkflowTestReleaseId,
      changed: false,
      recovery: 'recovered',
    },
  });
  const harness = createRecordingWorkflowStep();

  const result = await createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  );

  expect(result).toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded', changed: false },
  });
  expect(harness.stepNames()).toContain('record publication failure');
  expect(harness.stepNames().slice(-2)).toEqual([
    'refresh workshop consumer pages',
    'start wiki work',
  ]);
  expect(registryService.recordExecutionFailure).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
  // The failed commit attempt is still a real dependency failure; the
  // successful run outcome shows that reconciliation recovered it.
  expect(consoleError).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    operation: 'fail_publish_registry_snapshot',
    executionId: 'wf-publication-workers-test',
    error: { code: 'REGISTRY_POINTER_RESULT_AMBIGUOUS' },
  });
});

it('refreshes a terminal succeeded claim and skips a terminated claim', async () => {
  const fetch = vi.fn(async (_request: Request) => new Response(null, { status: 204 }));
  installVinextFetchHandlerStub(fetch);
  installPublicationWorkflowTestContext({
    claim: { status: 'terminal', publicationStatus: 'succeeded' },
  });
  const succeededHarness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    succeededHarness.step,
  )).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'terminal', publicationStatus: 'succeeded' },
  });
  expect(succeededHarness.stepNames()).toEqual([
    'register publication attempt',
    'refresh workshop consumer pages',
  ]);
  expect(fetch).toHaveBeenCalledOnce();

  expect(JSON.parse(fetch.mock.calls[0]?.[0].headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER) ?? 'null')).toEqual({
    schemaVersion: 1,
    data: { kind: 'publication', ...publicationWorkflowTestInput },
  });

  installPublicationWorkflowTestContext({
    claim: { status: 'terminal', publicationStatus: 'terminated' },
  });
  const terminatedHarness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    terminatedHarness.step,
  )).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'terminal', publicationStatus: 'terminated' },
  });
  expect(terminatedHarness.stepNames()).toEqual([
    'register publication attempt',
  ]);
  expect(fetch).toHaveBeenCalledOnce();
});

it('reports a failed scoped refresh and falls back to the full consumer refresh', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const fetch = vi.fn<FetchHandler>()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  installVinextFetchHandlerStub(fetch);
  const { registryService } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  )).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });

  expect(registryService.commitRegistrySnapshot).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(
    fetch.mock.calls[0]?.[0].headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
  ).not.toBeNull();
  expect(
    fetch.mock.calls[1]?.[0].headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
  ).toBeNull();
  const refreshCall = harness.calls.find(
    (call) => call.name === 'refresh workshop consumer pages',
  );
  expect(refreshCall?.attempts).toBe(1);
  expect(consoleWarn).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    level: 'warning',
    boundary: 'maintenance',
    operation: 'refresh_scoped_consumer_cache',
    error: { reason: 'response_rejected', providerStatus: 503 },
  });
});

it('retries the consumer refresh after both scoped and fallback refreshes fail', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const fetch = vi.fn<FetchHandler>()
    .mockRejectedValueOnce(new Error('scoped consumer cache failure'))
    .mockRejectedValueOnce(new Error('full consumer cache failure'))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  installVinextFetchHandlerStub(fetch);
  const { registryService } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  )).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });

  expect(registryService.commitRegistrySnapshot).toHaveBeenCalledOnce();
  expect(
    fetch.mock.calls[0]?.[0].headers.has(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
  ).toBe(true);
  expect(
    fetch.mock.calls[1]?.[0].headers.has(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER),
  ).toBe(false);
  const refreshCall = harness.calls.find(
    (call) => call.name === 'refresh workshop consumer pages',
  );
  expect(refreshCall?.attempts).toBe(2);
  expect(refreshCall?.delays).toEqual([1_000]);
  expect(consoleWarn).toHaveBeenCalledOnce();
});

it('does not record publication failure when consumer refresh retries exhaust', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { events, environment } = recordWorkflowSentryEvents();
  const fetch = vi.fn<FetchHandler>(() => new Response(null, { status: 503 }));
  installVinextFetchHandlerStub(fetch);
  const { service, registryService } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow(environment).run(
    createWorkflowEvent(),
    harness.step,
  )).rejects.toThrow();

  expect(registryService.commitRegistrySnapshot).toHaveBeenCalledOnce();
  // Each attempt dispatches the scoped refresh, then its full fallback.
  expect(fetch.mock.calls.map(([request]) => (
    request.headers.has(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER)
  ))).toEqual([true, false, true, false, true, false, true, false]);
  const refreshCall = harness.calls.find(
    (call) => call.name === 'refresh workshop consumer pages',
  );
  expect(refreshCall?.attempts).toBe(4);
  expect(refreshCall?.delays).toEqual([1_000, 1_000, 1_000]);
  expect(consoleWarn).toHaveBeenCalledTimes(4);
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
  expect(registryService.recordExecutionFailure).not.toHaveBeenCalled();
  expect(consoleError).toHaveBeenCalled();
  await vi.waitFor(() => expect(events).toHaveLength(1));
  const failure = JSON.parse(String(consoleError.mock.calls[0]?.[0]));
  expect(events[0]).toMatchObject({
    environment: 'preview',
    contexts: {
      workshop: {
        failureId: failure.failureId,
        boundary: 'workflow',
        subsystem: 'publication',
        operation: 'run_publication_workflow',
        error: { code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED' },
      },
    },
  });
  expect(JSON.stringify(events)).not.toContain(previewMaintenanceSecret);
});

it('maps a boundary failure to a non-retryable step error', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { service } = installPublicationWorkflowTestContext();
  const harness = createRecordingWorkflowStep();

  const rejection = createWorkflow().run(
    createWorkflowEvent({ instanceId: ' invalid workflow run id ' }),
    harness.step,
  );

  await expect(rejection).rejects.toBeInstanceOf(NonRetryableError);
  expect(harness.stepNames()).toEqual(['register publication attempt']);
  const [registerCall] = harness.calls;
  expect(registerCall?.attempts).toBe(1);
  expect(registerCall?.delays).toEqual([]);
  expect(service.registerAndClaimAttempt).not.toHaveBeenCalled();
  const boundaryFailure = JSON.parse(String(consoleError.mock.calls[0]?.[0]));
  expect(boundaryFailure).toMatchObject({
    event: 'workshop.failure',
    level: 'error',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
    attempt: 1,
  });
  // The invalid provider identity is omitted; the failure itself is kept.
  expect(boundaryFailure).not.toHaveProperty('executionId');
  // The run receives a reconstructed step error, reported once more as a warning.
  expect(consoleError).toHaveBeenCalledOnce();
  expect(consoleWarn).toHaveBeenCalledOnce();
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    level: 'warning',
    operation: 'run_publication_workflow',
    exception: {
      name: 'NonRetryableError',
      message: 'Publication Workflow run identity is invalid',
    },
  });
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
    schemaVersion: 1,
    data: { status: 'succeeded' },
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
  expect(order.filter((phase) => phase === 'build_artifact')).toHaveLength(2);
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
  expect(JSON.parse(String(consoleWarn.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'warning',
    subsystem: 'publication',
    operation: 'retry_build_artifact',
    retryable: true,
  });
});

it('durably waits beyond the step retry limit for the Registry FIFO turn', async () => {
  const queueBusy = new Error('Registry writer is still active');
  const { registryService } = installPublicationWorkflowTestContext();
  registryService.classifyFailure.mockReturnValue(registryQueueBusyFailure);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    registryService.sealRegistrySnapshot.mockRejectedValueOnce(queueBusy);
  }
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  )).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });

  expect(registryService.sealRegistrySnapshot).toHaveBeenCalledTimes(6);
  expect(registryService.recordExecutionFailure).not.toHaveBeenCalled();
  // A committed release starts the package's Wiki work, once, as the Workflow's last step.
  expect(wikiWork.start).toHaveBeenCalledExactlyOnceWith({
    kind: 'release_published',
    releasePublicationId: publicationWorkflowTestInput.releasePublicationId,
  });
  expect(harness.stepNames().at(-1)).toBe('start wiki work');
  expect(harness.stepNames().filter(
    (name) => name === 'seal registry snapshot',
  )).toHaveLength(6);
  const waits = harness.calls.filter(
    (call) => call.name === 'wait for registry writer',
  );
  expect(waits).toHaveLength(5);
  expect(waits.every((call) => call.delays[0] === 60_000)).toBe(true);
});

it('durably waits to reconcile Registry failure without stranding the head', async () => {
  const publishFailure = new Error('Registry publish failed');
  const queueBusy = new Error('Registry writer is still active');
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { registryService } = installPublicationWorkflowTestContext();
  registryService.commitRegistrySnapshot.mockRejectedValue(publishFailure);
  registryService.classifyFailure.mockImplementation((_phase, error) => (
    error === publishFailure
      ? {
          failure: {
            code: 'REGISTRY_POINTER_RESULT_AMBIGUOUS',
            classification: 'infrastructure',
            retryable: false,
            safeMessage: 'Registry publication outcome requires reconciliation',
          },
        }
      : registryQueueBusyFailure
  ));
  for (let attempt = 0; attempt < 5; attempt += 1) {
    registryService.recordExecutionFailure.mockRejectedValueOnce(queueBusy);
  }
  const harness = createRecordingWorkflowStep();

  await expect(createWorkflow().run(
    createWorkflowEvent(),
    harness.step,
  )).rejects.toThrow('Release publication failed safely');

  expect(registryService.commitRegistrySnapshot).toHaveBeenCalledOnce();
  expect(registryService.recordExecutionFailure).toHaveBeenCalledTimes(6);
  expect(harness.stepNames().filter(
    (name) => name === 'record publication failure',
  )).toHaveLength(6);
  const waits = harness.calls.filter(
    (call) => call.name === 'wait for registry writer',
  );
  expect(waits).toHaveLength(5);
  expect(waits.every((call) => call.delays[0] === 60_000)).toBe(true);
  // The original commit exception is the error; the terminal outcome a warning.
  expect(consoleError.mock.calls.map(([line]) => JSON.parse(String(line)).operation))
    .toEqual(['fail_publish_registry_snapshot']);
  expect(JSON.parse(String(consoleWarn.mock.calls.at(-1)?.[0]))).toMatchObject({
    level: 'warning',
    operation: 'run_publication_workflow',
    executionId: 'wf-publication-workers-test',
    error: { code: 'REGISTRY_POINTER_RESULT_AMBIGUOUS' },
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
  expect(service.buildAndPublishArtifact).toHaveBeenCalledTimes(4);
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
  expect(service.recordExecutionFailure).toHaveBeenCalledTimes(1);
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
    executionId: 'wf-publication-workers-test',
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
