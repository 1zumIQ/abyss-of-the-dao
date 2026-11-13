import {
  beforeEach,
  describe,
  expect,
  it,
  type Mocked,
  vi,
} from 'vitest';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  type WorkshopRegistryPublicationWorkflowStepService,
  type WorkshopPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const artifactSha256 = 'a'.repeat(64);
const registryRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const assetObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const workflowRunId = 'run-workshop-step-compatibility';
const context = Object.freeze({ workflowRunId, attempt: 1 });
const safeFailure = Object.freeze({
  code: 'PUBLICATION_BUILD_FAILED',
  classification: 'artifact_build' as const,
  retryable: false,
  safeMessage: 'The artifact could not be built safely',
});
const mockStepService: Mocked<WorkshopPublicationWorkflowStepService> = {
  registerAndClaimAttempt: vi.fn(),
  listUnverifiedAssetObjectIds: vi.fn(),
  publishAsset: vi.fn(),
  buildAndPublishArtifact: vi.fn(),
  classifyFailure: vi.fn(),
  recordExecutionFailure: vi.fn(),
};
const mockRegistryStepService: Mocked<WorkshopRegistryPublicationWorkflowStepService> = {
  prepareRegistryPublication: vi.fn(),
  classifyFailure: vi.fn(),
};

import {
  createPublicationWorkflowOperations,
  PublicationWorkflowBoundaryError,
} from './operations';

const {
  build_artifact: buildPublicationArtifactOperation,
  list_assets: listUnverifiedPublicationAssetsOperation,
  prepare_registry: prepareRegistryPublicationOperation,
  publish_asset: publishPublicationAssetOperation,
  record_failure: recordPublicationExecutionFailureOperation,
} = createPublicationWorkflowOperations({
  publication: () => mockStepService,
  registryPublication: () => mockRegistryStepService,
});

beforeEach(() => {
  for (const method of Object.values(mockStepService)) method.mockReset();
  for (const method of Object.values(mockRegistryStepService)) method.mockReset();
  mockStepService.listUnverifiedAssetObjectIds.mockResolvedValue({
    objectIds: [assetObjectId],
  });
  mockStepService.publishAsset.mockResolvedValue({ verifiedCount: 1 });
  mockStepService.buildAndPublishArtifact.mockResolvedValue({
    assetObjectCount: 2,
    artifactSha256,
    byteLength: 512,
  });
  mockRegistryStepService.prepareRegistryPublication.mockResolvedValue({
    registryRequestId,
  });
});

describe('publication Workflow durable operations', () => {
  it('prepares Registry publication from a current claimed input', async () => {
    const result = await prepareRegistryPublicationOperation(
      publicationWorkflowInputCodec.encode({ ...input }),
      context,
    );
    const executionFence = { ...input, workflowRunId };

    expect(mockRegistryStepService.prepareRegistryPublication).toHaveBeenCalledWith({
      fence: executionFence,
    });
    expect(result).toEqual(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'completed',
        value: { registryRequestId },
      }),
    );
  });

  it('freezes unverified work identities and publishes one asset per durable step', async () => {
    const executionFence = { ...input, workflowRunId };
    const listed = await listUnverifiedPublicationAssetsOperation(
      publicationWorkflowInputCodec.encode({
        ...input,
      }),
      context,
    );
    const published = await publishPublicationAssetOperation(
      publicationWorkflowAssetWorkStepInputCodec.encode({
        ...input,
        objectId: assetObjectId,
      }),
      context,
    );

    expect(mockStepService.listUnverifiedAssetObjectIds).toHaveBeenCalledWith(
      executionFence,
    );
    expect(listed).toEqual(publicationWorkflowAssetWorkStepOutputCodec.encode({
      status: 'completed',
      value: { objectIds: [assetObjectId] },
    }));
    expect(mockStepService.publishAsset).toHaveBeenCalledWith(
      executionFence,
      assetObjectId,
    );
    expect(published).toEqual(publicationWorkflowAssetStepOutputCodec.encode({
      status: 'completed',
      value: { verifiedCount: 1 },
    }));
  });

  it('classifies preparation failure in Registry and records it on the Publication attempt', async () => {
    const error = new Error('Registry preparation failed');
    mockRegistryStepService.prepareRegistryPublication.mockRejectedValueOnce(error);
    mockRegistryStepService.classifyFailure.mockReturnValueOnce({ failure: safeFailure });
    const { data: outcome } = await prepareRegistryPublicationOperation(
      publicationWorkflowInputCodec.encode(input),
      context,
    );

    expect(mockRegistryStepService.classifyFailure).toHaveBeenCalledWith('prepare_registry_publication', error);
    expect(mockStepService.classifyFailure).not.toHaveBeenCalled();
    if (outcome.status !== 'failed') throw new Error('Expected a failed preparation');
    await recordPublicationExecutionFailureOperation(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input, phase: 'prepare_registry_publication', failure: outcome.failure,
      }),
      context,
    );
    expect(mockStepService.recordExecutionFailure).toHaveBeenCalledWith({
      address: { ...input, workflowRunId }, phase: 'prepare_registry_publication', failure: safeFailure,
    });
  });

  it('strips same-version additive fields before executing current inputs', async () => {
    const current = publicationWorkflowInputCodec.encode({
      ...input,
    });
    const result = await buildPublicationArtifactOperation({
      ...current,
      futureRootField: 'ignored',
      data: { ...current.data, futureDataField: 'ignored' },
    }, context);

    expect(mockStepService.buildAndPublishArtifact).toHaveBeenCalledWith({
      ...input,
      workflowRunId,
    });
    expect(result).toEqual(
      publicationWorkflowArtifactStepOutputCodec.encode({
        status: 'completed',
        value: { assetObjectCount: 2, artifactSha256, byteLength: 512 },
      }),
    );
  });

  it('fails closed on a future claimed-step input before service work', async () => {
    const rejection = buildPublicationArtifactOperation({
      schemaVersion: 2,
      data: { ...input },
    }, context);

    await expect(rejection).rejects.toBeInstanceOf(PublicationWorkflowBoundaryError);
    await expect(rejection).rejects.toThrow(
      'Publication Workflow execution input is invalid',
    );
    expect(mockStepService.buildAndPublishArtifact).not.toHaveBeenCalled();
  });
});
