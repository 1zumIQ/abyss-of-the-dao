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
} from '../../../../tooling/testing/workflow-step-service';
import {
  withExpectedWorkflowRuntimeError,
} from '../../../../tooling/testing/with-expected-workflow-runtime-error';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('records safe failure after the initial attempt and three retries', async () => {
  const transientError = new Error('persistent artifact build failure');
  const runtimeAttempts: number[] = [];
  const { service, registryService, order } = installPublicationWorkflowTestContext();
  service.buildAndPublishArtifact.mockImplementation(async () => {
    runtimeAttempts.push(getStepMetadata().attempt);
    order.push('build_artifact');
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

  expect(service.buildAndPublishArtifact).toHaveBeenCalledTimes(4);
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
  expect(registryService.prepareRegistryPublication).not.toHaveBeenCalled();
  expect(registryService.publishRegistrySnapshot).not.toHaveBeenCalled();
  expect(order).toEqual([
    'register_attempt',
    'build_artifact',
    'build_artifact',
    'build_artifact',
    'build_artifact',
    'record_execution_failure',
  ]);
});
