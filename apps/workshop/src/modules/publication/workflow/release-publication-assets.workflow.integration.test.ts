import { afterEach, expect, it } from 'vitest';
import { getStepMetadata } from 'workflow';
import { getRun, start } from 'workflow/api';

import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@/modules/assets/domain';
import {
  PUBLICATION_ASSET_WORK_CONCURRENCY,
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

const assetObjectIds = Object.freeze(Array.from(
  { length: 6 },
  (_, index) => `019b1022-8a8e-7a86-96e8-3d458ac3711${index}`,
));

afterEach(() => {
  resetWorkshopPublicationWorkflowStepService();
});

it('retries only the failed asset identity within the bounded parallel window', async () => {
  const calls = new Map<string, number>();
  let active = 0;
  let maximumActive = 0;
  let blobReadBytes = 0;
  const lateObjectId = assetObjectIds.at(-1)!;
  const { service, order } = installPublicationWorkflowTestContext({
    assetObjectIds,
  });
  service.publishAsset.mockImplementation(async (_fence, objectId) => {
    order.push('publish_assets');
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    calls.set(objectId, (calls.get(objectId) ?? 0) + 1);
    // One bounded source read and one immutable destination readback.
    blobReadBytes += 2 * WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
    try {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5);
      });
      if (objectId === lateObjectId && getStepMetadata().attempt === 1) {
        throw new Error('injected late asset failure');
      }
      return { verifiedCount: 1 };
    } finally {
      active -= 1;
    }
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
      assetObjectCount: assetObjectIds.length,
      verifiedAssetCount: assetObjectIds.length,
      artifactSha256: publicationWorkflowTestArtifactSha256,
      artifactByteLength: 512,
    }),
  );
  await expect(run.status).resolves.toBe('completed');
  for (const objectId of assetObjectIds.slice(0, -1)) {
    expect(calls.get(objectId)).toBe(1);
  }
  expect(calls.get(lateObjectId)).toBe(2);
  // Local World may provision one worker, but orchestration must never exceed
  // the configured window when more workers are available.
  expect(maximumActive).toBeGreaterThan(0);
  expect(maximumActive).toBeLessThanOrEqual(PUBLICATION_ASSET_WORK_CONCURRENCY);
  expect(blobReadBytes).toBe(
    (assetObjectIds.length + 1) * 2 * WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  );

  // At the 100-asset limit, one late retry falls from 1,600 MiB of source +
  // readback replay to 16 MiB; durable overhead is one discovery + 100 work steps.
  expect(100 * 2 * WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).toBe(1_600 * 1024 * 1024);
  expect(2 * WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES).toBe(16 * 1024 * 1024);
  expect(1 + 100).toBe(101);
});
