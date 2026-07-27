import { afterEach, expect, it } from 'vitest';
import { getStepMetadata } from 'workflow';
import { getRun, start } from 'workflow/api';

import {
  publicationWorkflowInputCodec,
  type PublicationWorkflowResultEnvelopeV1,
} from '@/modules/publication/domain';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestInput,
  publicationWorkflowTestRetryableFailure,
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('retries a retryable step with a new runtime attempt and continues', async () => {
  const transientError = new Error('temporary planning failure');
  const runtimeAttempts: number[] = [];
  const { service, order } = installPublicationWorkflowTestContext();
  service.planObjects.mockImplementationOnce(async () => {
    runtimeAttempts.push(getStepMetadata().attempt);
    order.push('plan_objects');
    throw transientError;
  });
  service.planObjects.mockImplementationOnce(async () => {
    runtimeAttempts.push(getStepMetadata().attempt);
    order.push('plan_objects');
    return { assetObjectCount: 2 };
  });
  const started = await start(releasePublicationWorkflow, [
    publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
  ]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

  await expect(run.returnValue).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });
  await expect(run.status).resolves.toBe('completed');
  expect(service.planObjects).toHaveBeenCalledTimes(2);
  expect(runtimeAttempts).toEqual([1, 2]);
  expect(service.classifyFailure).toHaveBeenCalledOnce();
  expect(service.classifyFailure).toHaveBeenCalledWith(
    'plan_objects',
    transientError,
  );
  expect(service.classifyFailure).toHaveReturnedWith(
    publicationWorkflowTestRetryableFailure,
  );
  expect(order).toEqual([
    'register_attempt',
    'plan_objects',
    'plan_objects',
    'publish_assets',
    'publish_assets',
    'publish_assets',
    'build_artifact',
    'prepare_registry_publication',
    'publish_registry_snapshot',
  ]);
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
});
