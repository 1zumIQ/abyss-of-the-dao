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
} from '../../../../tooling/testing/workflow-step-service';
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
    'build_artifact',
    'publish_assets',
    'publish_assets',
    'publish_assets',
    'prepare_registry_publication',
    'publish_registry_snapshot',
    'publish_registry_snapshot',
  ]);
  expect(registryService.recordExecutionFailure).not.toHaveBeenCalled();
});

it('durably waits beyond transient retries for the Registry FIFO turn', async () => {
  const attempts: number[] = [];
  const { registryService } = installPublicationWorkflowTestContext();
  registryService.classifyFailure.mockReturnValue({
    failure: {
      code: 'REGISTRY_PUBLICATION_QUEUE_BUSY',
      classification: 'infrastructure',
      retryable: true,
      safeMessage: 'Registry publication is waiting for the current writer',
    },
    retryAfterMs: 1,
  });
  for (let attempt = 0; attempt < 5; attempt += 1) {
    registryService.publishRegistrySnapshot.mockImplementationOnce(async () => {
      attempts.push(getStepMetadata().attempt);
      throw new Error('Registry writer is still active');
    });
  }
  registryService.publishRegistrySnapshot.mockImplementationOnce(async () => {
    attempts.push(getStepMetadata().attempt);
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
  expect(attempts).toEqual([1, 1, 1, 1, 1, 1]);
  expect(registryService.publishRegistrySnapshot).toHaveBeenCalledTimes(6);
  expect(registryService.classifyFailure).toHaveBeenCalledTimes(5);
  expect(registryService.recordExecutionFailure).not.toHaveBeenCalled();
});
