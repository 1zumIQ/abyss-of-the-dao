import { afterEach, expect, it } from 'vitest';
import { getStepMetadata } from 'workflow';
import { WorkflowRunFailedError } from 'workflow/errors';
import { getRun, start } from 'workflow/api';

import {
  publicationWorkflowInputCodec,
  type PublicationWorkflowResultEnvelopeV1,
} from '@/modules/publication/domain';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestGeneration,
  publicationWorkflowTestInput,
  publicationWorkflowTestRetryableFailure,
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import {
  withExpectedWorkflowRuntimeError,
} from '../../../../tooling/testing/with-expected-workflow-runtime-error';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('records safe failure after the initial attempt and three retries', async () => {
  const transientError = new Error('persistent planning failure');
  const runtimeAttempts: number[] = [];
  const { service, registryService, order } = installPublicationWorkflowTestContext();
  service.planObjects.mockImplementation(async () => {
    runtimeAttempts.push(getStepMetadata().attempt);
    order.push('plan_objects');
    throw transientError;
  });
  const { failure, run, started } = await withExpectedWorkflowRuntimeError(
    {
      errorName: 'Error',
      stackMessage: 'Release publication failed safely',
    },
    async () => {
      const started = await start(releasePublicationWorkflow, [
        publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
      ]);
      const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);
      const failure: unknown = await run.returnValue.then(
        () => undefined,
        (error: unknown) => error,
      );
      return { failure, run, started };
    },
  );
  expect(WorkflowRunFailedError.is(failure)).toBe(true);
  await expect(run.status).resolves.toBe('failed');

  expect(service.planObjects).toHaveBeenCalledTimes(4);
  expect(runtimeAttempts).toEqual([1, 2, 3, 4]);
  expect(service.classifyFailure).toHaveBeenCalledTimes(4);
  expect(service.recordExecutionFailure).toHaveBeenCalledOnce();
  expect(service.recordExecutionFailure).toHaveBeenCalledWith({
    address: {
      ...publicationWorkflowTestInput,
      generation: publicationWorkflowTestGeneration,
      workflowRunId: started.runId,
    },
    failure: publicationWorkflowTestRetryableFailure.failure,
  });
  expect(service.listUnverifiedAssetObjectIds).not.toHaveBeenCalled();
  expect(service.publishAsset).not.toHaveBeenCalled();
  expect(service.buildAndPublishArtifact).not.toHaveBeenCalled();
  expect(service.finalizePublication).not.toHaveBeenCalled();
  expect(registryService.prepareRegistryPublication).not.toHaveBeenCalled();
  expect(registryService.publishRegistrySnapshot).not.toHaveBeenCalled();
  expect(order).toEqual([
    'register_attempt',
    'plan_objects',
    'plan_objects',
    'plan_objects',
    'plan_objects',
    'record_execution_failure',
  ]);
});
