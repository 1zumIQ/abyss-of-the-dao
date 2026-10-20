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
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowSealRegistryStepOutputCodec,
  type WorkshopRegistryPublicationWorkflowStepService,
  type WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const generation = 7;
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
const queueBusyFailure = Object.freeze({
  failure: {
    code: 'REGISTRY_PUBLICATION_QUEUE_BUSY',
    classification: 'infrastructure' as const,
    retryable: true,
    safeMessage: 'Registry publication is waiting for the current writer',
  },
  retryAfterMs: 60_000,
});

const {
  mockStepService,
  mockRegistryStepService,
} = vi.hoisted(() => ({
  mockStepService: {
    registerAndClaimAttempt: vi.fn(),
    listUnverifiedAssetObjectIds: vi.fn(),
    publishAsset: vi.fn(),
    buildAndPublishArtifact: vi.fn(),
    classifyFailure: vi.fn(),
    recordExecutionFailure: vi.fn(),
  } as Mocked<WorkshopPublicationWorkflowStepService>,
  mockRegistryStepService: {
    prepareRegistryPublication: vi.fn(),
    sealRegistrySnapshot: vi.fn(),
    commitRegistrySnapshot: vi.fn(),
    publishRegistrySnapshot: vi.fn(),
    classifyFailure: vi.fn(),
    recordExecutionFailure: vi.fn(),
  } as Mocked<WorkshopRegistryPublicationWorkflowStepService>,
}));

vi.mock('@/modules/publication/workflow/step-service', () => ({
  getWorkshopPublicationWorkflowStepService: () => mockStepService,
  getWorkshopRegistryPublicationWorkflowStepService: () => mockRegistryStepService,
}));

import {
  buildPublicationArtifactOperation,
  commitRegistrySnapshotOperation,
  listUnverifiedPublicationAssetsOperation,
  prepareRegistryPublicationOperation,
  PublicationWorkflowBoundaryError,
  publishPublicationAssetOperation,
  recordPublicationExecutionFailureOperation,
  sealRegistrySnapshotOperation,
} from './operations';

const registryInput = publicationWorkflowPublishRegistryStepInputCodec.encode({
  fence: { ...input, generation, workflowRunId },
  registryRequestId,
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
  mockRegistryStepService.sealRegistrySnapshot.mockResolvedValue(undefined);
  mockRegistryStepService.commitRegistrySnapshot.mockResolvedValue({
    releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
    changed: true,
    recovery: 'committed',
  });
  mockRegistryStepService.recordExecutionFailure.mockResolvedValue({
    status: 'recorded',
  });
  mockStepService.recordExecutionFailure.mockResolvedValue(undefined);
});

describe('publication Workflow durable operations', () => {
  it('executes the artifact operation from its current durable input', async () => {
    const result = await buildPublicationArtifactOperation(
      publicationWorkflowClaimedStepInputCodec.encode({ ...input, generation }),
      context,
    );

    expect(mockStepService.buildAndPublishArtifact).toHaveBeenCalledWith({
      ...input,
      generation,
      workflowRunId,
    });
    expect(result).toEqual(publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'completed',
      value: { assetObjectCount: 2, artifactSha256, byteLength: 512 },
    }));
  });

  it('prepares Registry publication from a current claimed input', async () => {
    const result = await prepareRegistryPublicationOperation(
      publicationWorkflowClaimedStepInputCodec.encode({ ...input, generation }),
      context,
    );
    const executionFence = { ...input, generation, workflowRunId };

    expect(mockRegistryStepService.prepareRegistryPublication).toHaveBeenCalledWith({
      fence: executionFence,
    });
    expect(result).toEqual(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'completed',
        value: { fence: executionFence, registryRequestId },
      }),
    );
  });

  it('freezes unverified work identities and publishes one asset per durable step', async () => {
    const executionFence = { ...input, generation, workflowRunId };
    const listed = await listUnverifiedPublicationAssetsOperation(
      publicationWorkflowClaimedStepInputCodec.encode({
        ...input,
        generation,
      }),
      context,
    );
    const published = await publishPublicationAssetOperation(
      publicationWorkflowAssetWorkStepInputCodec.encode({
        ...input,
        generation,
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

  it('seals and commits only the exact prepared fence and Registry request', async () => {
    await expect(sealRegistrySnapshotOperation(registryInput, context)).resolves.toEqual(
      publicationWorkflowSealRegistryStepOutputCodec.encode({
        status: 'completed',
        value: null,
      }),
    );
    await expect(commitRegistrySnapshotOperation(registryInput, context)).resolves.toEqual(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'completed',
        value: {
          releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
          changed: true,
          recovery: 'committed',
        },
      }),
    );

    expect(mockRegistryStepService.sealRegistrySnapshot).toHaveBeenCalledExactlyOnceWith(
      registryInput.data,
    );
    expect(mockRegistryStepService.commitRegistrySnapshot).toHaveBeenCalledExactlyOnceWith(
      registryInput.data,
    );
    expect(mockRegistryStepService.publishRegistrySnapshot).not.toHaveBeenCalled();
  });

  it.each([
    ['seal', sealRegistrySnapshotOperation, publicationWorkflowSealRegistryStepOutputCodec],
    ['commit', commitRegistrySnapshotOperation, publicationWorkflowPublishRegistryStepOutputCodec],
  ] as const)(
    'projects Registry writer contention during %s as a durable wait result',
    async (_name, operation, outputCodec) => {
      const queueBusy = new Error('Registry writer is active');
      mockRegistryStepService.sealRegistrySnapshot.mockRejectedValue(queueBusy);
      mockRegistryStepService.commitRegistrySnapshot.mockRejectedValue(queueBusy);
      mockRegistryStepService.classifyFailure.mockReturnValue(queueBusyFailure);

      await expect(operation(registryInput, context)).resolves.toEqual(
        outputCodec.encode({
          status: 'waiting',
          retryAfterMs: 60_000,
        }),
      );
    },
  );

  it.each([
    ['seal', sealRegistrySnapshotOperation],
    ['commit', commitRegistrySnapshotOperation],
  ] as const)(
    'rejects a durable %s fence from a different Workflow run',
    async (_name, operation) => {
      const rejection = operation(
        publicationWorkflowPublishRegistryStepInputCodec.encode({
          fence: { ...input, generation, workflowRunId: 'run-other' },
          registryRequestId,
        }),
        context,
      );

      await expect(rejection).rejects.toBeInstanceOf(PublicationWorkflowBoundaryError);
      await expect(rejection).rejects.toThrow('Registry publication Workflow fence is invalid');
      expect(mockRegistryStepService.sealRegistrySnapshot).not.toHaveBeenCalled();
      expect(mockRegistryStepService.commitRegistrySnapshot).not.toHaveBeenCalled();
    },
  );

  it('records the current core failure and writes a V2 ack', async () => {
    const result = await recordPublicationExecutionFailureOperation(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: { owner: 'core', phase: 'build_artifact' },
        failure: safeFailure,
      }),
      context,
    );

    expect(mockStepService.recordExecutionFailure).toHaveBeenCalledWith({
      address: { ...input, generation, workflowRunId },
      failure: safeFailure,
    });
    expect(result).toEqual(
      publicationWorkflowFailureRecordStepResultCodec.encode({ status: 'recorded' }),
    );
  });

  it('routes Registry failure reconciliation without using the ordinary recorder', async () => {
    mockRegistryStepService.recordExecutionFailure.mockResolvedValue({
      status: 'recovered_succeeded',
      value: {
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
        changed: true,
        recovery: 'recovered',
      },
    });
    const persisted = publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase: {
        owner: 'registry',
        phase: 'publish_registry_snapshot',
        registryRequestId,
      },
      failure: safeFailure,
    });
    const result = await recordPublicationExecutionFailureOperation(persisted, context);

    expect(mockRegistryStepService.recordExecutionFailure).toHaveBeenCalledWith({
      address: { ...input, generation, workflowRunId },
      phase: persisted.data.phase,
      failure: safeFailure,
    });
    expect(mockStepService.recordExecutionFailure).not.toHaveBeenCalled();
    expect(result).toEqual(
      publicationWorkflowFailureRecordStepResultCodec.encode({
        status: 'recovered_succeeded',
        value: {
          releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
          changed: true,
          recovery: 'recovered',
        },
      }),
    );
  });

  it('projects failure-reconciliation writer contention as the same wait result', async () => {
    const queueBusy = new Error('Registry writer is active');
    mockRegistryStepService.recordExecutionFailure.mockRejectedValue(queueBusy);
    mockRegistryStepService.classifyFailure.mockReturnValue(queueBusyFailure);
    const persisted = publicationWorkflowFailureStepInputCodec.encode({
      ...input,
      generation,
      phase: {
        owner: 'registry',
        phase: 'publish_registry_snapshot',
        registryRequestId,
      },
      failure: safeFailure,
    });

    await expect(
      recordPublicationExecutionFailureOperation(persisted, context),
    ).resolves.toEqual(publicationWorkflowFailureRecordStepResultCodec.encode({
      status: 'waiting',
      retryAfterMs: 60_000,
    }));
    expect(mockRegistryStepService.recordExecutionFailure).toHaveBeenCalledOnce();
  });

  it('strips same-version additive fields before executing current inputs', async () => {
    const current = publicationWorkflowClaimedStepInputCodec.encode({
      ...input,
      generation,
    });
    const result = await buildPublicationArtifactOperation({
      ...current,
      futureRootField: 'ignored',
      data: { ...current.data, futureDataField: 'ignored' },
    }, context);

    expect(mockStepService.buildAndPublishArtifact).toHaveBeenCalledWith({
      ...input,
      generation,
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
      data: { ...input, generation },
    }, context);

    await expect(rejection).rejects.toBeInstanceOf(PublicationWorkflowBoundaryError);
    await expect(rejection).rejects.toThrow(
      'Publication Workflow claimed step input is invalid',
    );
    expect(mockStepService.buildAndPublishArtifact).not.toHaveBeenCalled();
  });
});
