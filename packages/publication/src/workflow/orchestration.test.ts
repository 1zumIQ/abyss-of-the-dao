import { expect, it, vi } from 'vitest';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
} from '@daoyuan/publication/domain';

import {
  runReleasePublicationWorkflow,
  type PublicationWorkflowSteps,
} from './orchestration';

const input = {
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
};
const requestId = '019b1022-8a8e-7a86-96e8-3d458ac37104';

const assetDone = publicationWorkflowAssetStepOutputCodec.encode({
  status: 'completed', value: { verifiedCount: 1 },
});

function steps(assetObjectIds: string[]) {
  return {
    fatal(message: string): never { throw new Error(message); },
    registerAttempt: vi.fn(async () => publicationWorkflowClaimStepOutputCodec.encode({
      status: 'completed', value: { status: 'acquired' },
    })),
    listAssets: async () => publicationWorkflowAssetWorkStepOutputCodec.encode({
      status: 'completed', value: { objectIds: assetObjectIds },
    }),
    publishAsset: vi.fn(async () => assetDone),
    buildArtifact: async () => publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'completed', value: {
        assetObjectCount: assetObjectIds.length, artifactSha256: 'a'.repeat(64), byteLength: 512,
      },
    }),
    prepareRegistry: vi.fn(async () => publicationWorkflowPrepareRegistryStepOutputCodec.encode({
      status: 'completed', value: { registryRequestId: requestId },
    })),
    handoffToRegistryQueue: vi.fn(async () => undefined),
    recordFailure: vi.fn(async () => null),
  } satisfies PublicationWorkflowSteps;
}

it('bounds concurrent object writes before handing off to Registry', async () => {
  const objectIds = Array.from({ length: PUBLICATION_ASSET_WORK_CONCURRENCY + 1 }, (_, i) => (
    `019b1022-8a8e-7a86-96e8-3d458ac3${String(i).padStart(4, '0')}`
  ));
  const workflow = steps(objectIds);
  const releases: Array<() => void> = [];
  workflow.publishAsset.mockImplementation(() => new Promise(resolve => {
    releases.push(() => resolve(assetDone));
  }));
  const run = runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow);
  await vi.waitFor(() => expect(releases).toHaveLength(PUBLICATION_ASSET_WORK_CONCURRENCY));
  expect(workflow.handoffToRegistryQueue).not.toHaveBeenCalled();
  for (const release of releases) release();
  await vi.waitFor(() => expect(releases).toHaveLength(objectIds.length));
  releases.at(-1)!();
  await run;
  expect(workflow.handoffToRegistryQueue).toHaveBeenCalledExactlyOnceWith(requestId);
});

it('lets other issued writes settle before rejecting an asset step', async () => {
  const failure = new Error('asset step invocation stopped');
  const workflow = steps([
    '019b1022-8a8e-7a86-96e8-3d458ac37105',
    '019b1022-8a8e-7a86-96e8-3d458ac37106',
  ]);
  let finish!: () => void;
  const inFlight = new Promise<typeof assetDone>(resolve => { finish = () => resolve(assetDone); });
  workflow.publishAsset.mockRejectedValueOnce(failure).mockReturnValueOnce(inFlight);
  const settled = vi.fn();
  const run = runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow)
    .then(settled, settled);
  await vi.waitFor(() => expect(workflow.publishAsset).toHaveBeenCalledTimes(2));
  expect(settled).not.toHaveBeenCalled();
  finish();
  await run;
  expect(settled).toHaveBeenCalledWith(failure);
  expect(workflow.prepareRegistry).not.toHaveBeenCalled();
});
