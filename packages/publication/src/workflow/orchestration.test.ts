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
import { PublicationWorkflowTerminalError } from './terminal-error';

const input = {
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
};
const requestId = '019b1022-8a8e-7a86-96e8-3d458ac37104';

const assetDone = publicationWorkflowAssetStepOutputCodec.encode({
  status: 'completed', value: { verifiedCount: 1 },
});

function steps(assetObjectIds: string[]) {
  const operations = {
    register_attempt: vi.fn(async (_input: unknown) => publicationWorkflowClaimStepOutputCodec.encode({
      status: 'completed', value: { status: 'acquired' },
    })),
    list_assets: async (_input: unknown) => publicationWorkflowAssetWorkStepOutputCodec.encode({
      status: 'completed', value: { objectIds: assetObjectIds },
    }),
    publish_asset: vi.fn(async (_input: unknown) => assetDone),
    build_artifact: async (_input: unknown) => publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'completed', value: {
        assetObjectCount: assetObjectIds.length, artifactSha256: 'a'.repeat(64), byteLength: 512,
      },
    }),
    prepare_registry: vi.fn(async (_input: unknown) => publicationWorkflowPrepareRegistryStepOutputCodec.encode({
      status: 'completed', value: { registryRequestId: requestId },
    })),
    record_failure: vi.fn(async (_input: unknown) => null),
  };
  const workflow = {
    fatal(message: string): never { throw new Error(message); },
    run: vi.fn((_name: string, operation: keyof typeof operations, stepInput: unknown) => (
      operations[operation](stepInput)
    )),
    handoffToRegistryQueue: vi.fn(async (_name: string, _registryRequestId: string) => undefined),
  } satisfies PublicationWorkflowSteps;
  return { operations, workflow };
}

it('names each step and the operation it runs', async () => {
  const objectIds = ['019b1022-8a8e-7a86-96e8-3d458ac37105', '019b1022-8a8e-7a86-96e8-3d458ac37106'];
  const { workflow } = steps(objectIds);

  await runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow);

  // Workflows persists step results by name: these names are a replay contract.
  expect(workflow.run.mock.calls.map(([name, operation]) => [name, operation])).toEqual([
    ['register publication attempt', 'register_attempt'],
    ['build publication artifact', 'build_artifact'],
    ['list publication assets', 'list_assets'],
    ...objectIds.map((objectId) => [`publish asset ${objectId}`, 'publish_asset']),
    ['prepare registry publication', 'prepare_registry'],
  ]);
  expect(workflow.handoffToRegistryQueue).toHaveBeenCalledExactlyOnceWith(
    'send publication to Registry Queue', requestId,
  );
});

it('records a classified failure as its own step before failing safely', async () => {
  const { operations, workflow } = steps([]);
  const failure = {
    code: 'PUBLICATION_BUILD_FAILED',
    classification: 'artifact_build' as const,
    retryable: false,
    safeMessage: 'The artifact could not be built safely',
  };
  operations.register_attempt.mockResolvedValueOnce(publicationWorkflowClaimStepOutputCodec.encode({
    status: 'failed', failure,
  }));

  const error = await runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow)
    .catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(PublicationWorkflowTerminalError);
  expect(error).toMatchObject({ code: failure.code, classification: failure.classification, retryable: false });
  expect(workflow.run.mock.calls.map(([name, operation]) => [name, operation])).toEqual([
    ['register publication attempt', 'register_attempt'],
    ['record publication failure', 'record_failure'],
  ]);
  expect(workflow.handoffToRegistryQueue).not.toHaveBeenCalled();
});

it('bounds concurrent object writes before handing off to Registry', async () => {
  const objectIds = Array.from({ length: 2 * PUBLICATION_ASSET_WORK_CONCURRENCY + 1 }, (_, i) => (
    `019b1022-8a8e-7a86-96e8-3d458ac3${String(i).padStart(4, '0')}`
  ));
  const { operations, workflow } = steps(objectIds);
  const inFlight: Array<() => void> = [];
  operations.publish_asset.mockImplementation(() => new Promise(resolve => {
    inFlight.push(() => resolve(assetDone));
  }));
  const run = runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow);
  for (let settled = 0; settled < objectIds.length;) {
    const batch = Math.min(PUBLICATION_ASSET_WORK_CONCURRENCY, objectIds.length - settled);
    await vi.waitFor(() => expect(operations.publish_asset).toHaveBeenCalledTimes(settled + batch));
    expect(inFlight).toHaveLength(batch);
    expect(workflow.handoffToRegistryQueue).not.toHaveBeenCalled();
    for (const release of inFlight.splice(0)) release();
    settled += batch;
  }
  await run;
  expect(workflow.handoffToRegistryQueue).toHaveBeenCalledExactlyOnceWith(
    'send publication to Registry Queue', requestId,
  );
});

it('lets other issued writes settle before rejecting an asset step', async () => {
  const failure = new Error('asset step invocation stopped');
  const { operations, workflow } = steps([
    '019b1022-8a8e-7a86-96e8-3d458ac37105',
    '019b1022-8a8e-7a86-96e8-3d458ac37106',
  ]);
  let finish!: () => void;
  const inFlight = new Promise<typeof assetDone>(resolve => { finish = () => resolve(assetDone); });
  operations.publish_asset.mockRejectedValueOnce(failure).mockReturnValueOnce(inFlight);
  const settled = vi.fn();
  const run = runReleasePublicationWorkflow(publicationWorkflowInputCodec.encode(input), workflow)
    .then(settled, settled);
  await vi.waitFor(() => expect(operations.publish_asset).toHaveBeenCalledTimes(2));
  expect(settled).not.toHaveBeenCalled();
  finish();
  await run;
  expect(settled).toHaveBeenCalledWith(failure);
  expect(operations.prepare_registry).not.toHaveBeenCalled();
});
