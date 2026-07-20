import { afterEach, expect, it } from 'vitest';
import { getRun, start } from 'workflow/api';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowResultCodec,
  type PublicationWorkflowResultEnvelopeV1,
} from '@/modules/publication/domain';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestArtifactSha256,
  publicationWorkflowTestGeneration,
  publicationWorkflowTestInput,
  publicationWorkflowTestReleaseId,
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('executes the durable publication workflow successfully in Local World', async () => {
  const { service, order } = installPublicationWorkflowTestContext();
  const started = await start(releasePublicationWorkflow, [
    publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
  ]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

  expect(started.runId).toMatch(/^wrun_/u);
  await expect(run.returnValue).resolves.toEqual(
    publicationWorkflowResultCodec.encode({
      status: 'succeeded',
      releaseId: publicationWorkflowTestReleaseId,
      changed: true,
      assetObjectCount: 2,
      verifiedAssetCount: 2,
      artifactSha256: publicationWorkflowTestArtifactSha256,
      artifactByteLength: 512,
    }),
  );
  await expect(run.status).resolves.toBe('completed');

  expect(order).toEqual([
    'register_attempt',
    'plan_objects',
    'publish_assets',
    'build_artifact',
    'finalize_publication',
  ]);
  expect(service.registerAndClaimAttempt).toHaveBeenCalledWith({
    ...publicationWorkflowTestInput,
    workflowRunId: started.runId,
  });
  const fence = {
    ...publicationWorkflowTestInput,
    generation: publicationWorkflowTestGeneration,
    workflowRunId: started.runId,
  };
  for (const operation of [
    service.planObjects,
    service.publishAssets,
    service.buildAndPublishArtifact,
    service.finalizePublication,
  ]) {
    expect(operation).toHaveBeenCalledOnce();
    expect(operation).toHaveBeenCalledWith(fence);
  }
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
});
