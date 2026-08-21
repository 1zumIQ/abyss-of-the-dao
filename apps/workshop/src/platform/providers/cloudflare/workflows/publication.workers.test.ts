import { NonRetryableError } from 'cloudflare:workflows';
import { afterEach, expect, it, vi } from 'vitest';

import {
  publicationWorkflowInputCodec,
} from '@/modules/publication/domain';
import {
  WorkshopReleasePublicationWorkflow,
} from '@/platform/providers/cloudflare/workflows/publication';
import {
  createRecordingWorkflowStep,
  createWorkflowEntrypointTestContext,
} from '../../../../../tooling/testing/cloudflare-workflow-step-harness';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestAssetObjectIds,
  publicationWorkflowTestInput,
  publicationWorkflowTestRetryableFailure,
} from '../../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../../tooling/testing/workflow-step-service';

const instanceId = 'wf-publication-workers-test';

function createWorkflow() {
  return new WorkshopReleasePublicationWorkflow(
    createWorkflowEntrypointTestContext(),
    {} as CloudflareEnv,
  );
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
    'publish registry snapshot',
  ]);
  expect(order).toEqual([
    'register_attempt',
    'build_artifact',
    'publish_assets',
    'publish_assets',
    'publish_assets',
    'prepare_registry_publication',
    'publish_registry_snapshot',
  ]);
  for (const call of harness.calls) {
    expect(call.attempts).toBe(1);
    expect(call.delays).toEqual([]);
  }
});

it('maps a boundary failure to a non-retryable step error', async () => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'error',
    boundary: 'workflow',
    subsystem: 'publication',
    operation: 'run_publication_workflow',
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

it('bounds retries at three and records the classified failure', async () => {
  const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const transientError = new Error('persistent artifact build failure');
  const { service, order } = installPublicationWorkflowTestContext();
  service.buildAndPublishArtifact.mockImplementation(async () => {
    order.push('build_artifact');
    throw transientError;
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
  expect(JSON.parse(String(consoleError.mock.calls[0]?.[0]))).toMatchObject({
    event: 'workshop.failure',
    level: 'error',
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
