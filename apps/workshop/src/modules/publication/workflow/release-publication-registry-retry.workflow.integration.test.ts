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
} from '../../../../tooling/testing/publication-workflow-fixture';
import {
  resetWorkshopPublicationWorkflowStepService,
} from '../../../../tooling/testing/publication-workflow-step-service';
import { releasePublicationWorkflow } from './release-publication';

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('retries Registry publication within the same durable step identity', async () => {
  const attempts: number[] = [];
  const { registryService, order } = installPublicationWorkflowTestContext();
  registryService.publishRegistrySnapshot.mockImplementationOnce(async () => {
    attempts.push(getStepMetadata().attempt);
    order.push('publish_registry_snapshot');
    throw new Error('temporary private pointer provider failure');
  });
  registryService.publishRegistrySnapshot.mockImplementationOnce(async () => {
    attempts.push(getStepMetadata().attempt);
    order.push('publish_registry_snapshot');
    return {
      releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
      changed: true,
      recovery: 'committed',
    };
  });

  const started = await start(releasePublicationWorkflow, [
    publicationWorkflowInputCodec.encode(publicationWorkflowTestInput),
  ]);
  const run = getRun<PublicationWorkflowResultEnvelopeV1>(started.runId);

  await expect(run.returnValue).resolves.toMatchObject({
    schemaVersion: 1,
    data: { status: 'succeeded' },
  });
  expect(attempts).toEqual([1, 2]);
  expect(registryService.classifyFailure).toHaveBeenCalledOnce();
  expect(registryService.classifyFailure).toHaveBeenCalledWith(
    'publish_registry_snapshot',
    expect.any(Error),
  );
  expect(order).toEqual([
    'register_attempt',
    'plan_objects',
    'publish_assets',
    'publish_assets',
    'publish_assets',
    'build_artifact',
    'prepare_registry_publication',
    'publish_registry_snapshot',
    'publish_registry_snapshot',
  ]);
  expect(registryService.recordExecutionFailure).not.toHaveBeenCalled();
});
