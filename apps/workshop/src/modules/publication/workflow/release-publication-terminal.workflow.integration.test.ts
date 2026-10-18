import { afterEach, expect, it } from 'vitest';
import { getRun, start } from 'workflow/api';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowResultCodec,
  type PublicationWorkflowResultEnvelopeV1,
} from '@/modules/publication/domain';
import {
  installPublicationWorkflowTestContext,
  publicationWorkflowTestInput,
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('stops after a terminal publication claim', async () => {
  const { service, registryService, order } = installPublicationWorkflowTestContext({
    claim: { status: 'terminal', publicationStatus: 'succeeded' },
  });
  const started = await start(releasePublicationWorkflow, [
    publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
  ]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

  await expect(run.returnValue).resolves.toEqual(
    publicationWorkflowResultCodec.encode({
      status: 'terminal',
      publicationStatus: 'succeeded',
    }),
  );
  await expect(run.status).resolves.toBe('completed');
  expect(order).toEqual(['register_attempt']);
  expect(service.planObjects).not.toHaveBeenCalled();
  expect(service.listUnverifiedAssetObjectIds).not.toHaveBeenCalled();
  expect(service.publishAsset).not.toHaveBeenCalled();
  expect(service.buildAndPublishArtifact).not.toHaveBeenCalled();
  expect(service.finalizePublication).not.toHaveBeenCalled();
  expect(registryService.prepareRegistryPublication).not.toHaveBeenCalled();
  expect(registryService.publishRegistrySnapshot).not.toHaveBeenCalled();
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
});
