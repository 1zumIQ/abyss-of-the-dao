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

it('reconciles an already-switched Registry pointer as durable success', async () => {
  const failure = Object.freeze({
    code: 'REGISTRY_POINTER_RESULT_AMBIGUOUS',
    classification: 'infrastructure' as const,
    retryable: false,
    safeMessage: 'Registry publication outcome requires reconciliation',
  });
  const { service, registryService, order } = installPublicationWorkflowTestContext();
  registryService.publishRegistrySnapshot.mockImplementation(async () => {
    order.push('publish_registry_snapshot');
    throw new Error('provider timeout after private pointer CAS');
  });
  registryService.classifyFailure.mockReturnValue({ failure });
  registryService.recordExecutionFailure.mockImplementation(async () => {
    order.push('record_execution_failure');
    return {
      status: 'recovered_succeeded',
      value: {
        releaseId: publicationWorkflowTestReleaseId,
        changed: true,
        recovery: 'recovered',
      },
    };
  });

  const started = await start(releasePublicationWorkflow, [
    publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
  ]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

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
    'publish_assets',
    'publish_assets',
    'build_artifact',
    'prepare_registry_publication',
    'publish_registry_snapshot',
    'record_execution_failure',
  ]);
  expect(registryService.recordExecutionFailure).toHaveBeenCalledOnce();
  expect(service.recordExecutionFailure).not.toHaveBeenCalled();
});
