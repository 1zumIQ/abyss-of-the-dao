import {
  beforeAll,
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
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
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

const {
  mockStepService,
  mockRegistryStepService,
  safeFailure,
  workflowRunId,
} = vi.hoisted(() => ({
  workflowRunId: 'run-workshop-step-compatibility',
  safeFailure: Object.freeze({
    code: 'PUBLICATION_BUILD_FAILED',
    classification: 'artifact_build' as const,
    retryable: false,
    safeMessage: 'The artifact could not be built safely',
  }),
  mockStepService: {
    registerAndClaimAttempt: vi.fn(),
    planObjects: vi.fn(),
    listUnverifiedAssetObjectIds: vi.fn(),
    publishAsset: vi.fn(),
    buildAndPublishArtifact: vi.fn(),
    classifyFailure: vi.fn(),
    recordExecutionFailure: vi.fn(),
  } as Mocked<WorkshopPublicationWorkflowStepService>,
  mockRegistryStepService: {
    prepareRegistryPublication: vi.fn(),
    publishRegistrySnapshot: vi.fn(),
    classifyFailure: vi.fn(),
    recordExecutionFailure: vi.fn(),
  } as Mocked<WorkshopRegistryPublicationWorkflowStepService>,
}));

vi.mock('workflow', () => ({
  FatalError: class FatalError extends Error {},
  RetryableError: class RetryableError extends Error {},
  getStepMetadata: () => ({ attempt: 1 }),
  getWorkflowMetadata: () => ({ workflowRunId }),
}));

vi.mock('@/modules/publication/server', () => ({
  WorkshopPublicationError: class WorkshopPublicationError extends Error {
    readonly failure = safeFailure;
  },
}));

vi.mock('@/modules/publication/workflow/step-service', () => ({
  getWorkshopPublicationWorkflowStepService: () => mockStepService,
  getWorkshopRegistryPublicationWorkflowStepService: () => mockRegistryStepService,
}));

let steps: typeof import('./steps');

beforeAll(async () => {
  steps = await import('./steps');
});

beforeEach(() => {
  for (const method of Object.values(mockStepService)) method.mockReset();
  for (const method of Object.values(mockRegistryStepService)) method.mockReset();
  mockStepService.planObjects.mockResolvedValue({ assetObjectCount: 2 });
  mockStepService.listUnverifiedAssetObjectIds.mockResolvedValue({
    objectIds: [assetObjectId],
  });
  mockStepService.publishAsset.mockResolvedValue({ verifiedCount: 1 });
  mockStepService.buildAndPublishArtifact.mockResolvedValue({
    artifactSha256,
    byteLength: 512,
  });
  mockRegistryStepService.prepareRegistryPublication.mockResolvedValue({
    registryRequestId,
  });
  mockRegistryStepService.publishRegistrySnapshot.mockResolvedValue({
    releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
    changed: true,
    recovery: 'committed',
  });
  mockRegistryStepService.recordExecutionFailure.mockResolvedValue({
    status: 'recorded',
  });
  mockStepService.recordExecutionFailure.mockResolvedValue(undefined);
});

describe('publication Workflow durable step boundaries', () => {
  it.each([
    {
      name: 'plan',
      run: () => steps.planPublicationObjectsStep(
        publicationWorkflowClaimedStepInputCodec.encode({ ...input, generation }),
      ),
      service: () => mockStepService.planObjects,
      expected: publicationWorkflowPlanStepOutputCodec.encode({
        status: 'completed',
        value: { assetObjectCount: 2 },
      }),
    },
    {
      name: 'artifact',
      run: () => steps.buildPublicationArtifactStep(
        publicationWorkflowClaimedStepInputCodec.encode({ ...input, generation }),
      ),
      service: () => mockStepService.buildAndPublishArtifact,
      expected: publicationWorkflowArtifactStepOutputCodec.encode({
        status: 'completed' as const,
        value: { artifactSha256, byteLength: 512 },
      }),
    },
  ])(
    'executes the $name step from its current durable input',
    async ({ run, service, expected }) => {
      const result = await run();

      expect(service()).toHaveBeenCalledWith({
        ...input,
        generation,
        workflowRunId,
      });
      expect(result).toEqual(expected);
    },
  );

  it('prepares Registry publication from a current claimed input', async () => {
    const result = await steps.prepareRegistryPublicationStep(
      publicationWorkflowClaimedStepInputCodec.encode({ ...input, generation }),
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
    const listed = await steps.listUnverifiedPublicationAssetsStep(
      publicationWorkflowClaimedStepInputCodec.encode({
        ...input,
        generation,
      }),
    );
    const published = await steps.publishPublicationAssetStep(
      publicationWorkflowAssetWorkStepInputCodec.encode({
        ...input,
        generation,
        objectId: assetObjectId,
      }),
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

  it('publishes only the exact prepared fence and Registry request', async () => {
    const inputEnvelope = publicationWorkflowPublishRegistryStepInputCodec.encode({
      fence: { ...input, generation, workflowRunId },
      registryRequestId,
    });
    const result = await steps.publishRegistrySnapshotStep(inputEnvelope);

    expect(mockRegistryStepService.publishRegistrySnapshot).toHaveBeenCalledWith(
      inputEnvelope.data,
    );
    expect(result).toEqual(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'completed',
        value: {
          releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
          changed: true,
          recovery: 'committed',
        },
      }),
    );
  });

  it('rejects a durable publish fence from a different Workflow run', async () => {
    await expect(steps.publishRegistrySnapshotStep(
      publicationWorkflowPublishRegistryStepInputCodec.encode({
        fence: { ...input, generation, workflowRunId: 'run-other' },
        registryRequestId,
      }),
    )).rejects.toThrow('Registry publication Workflow fence is invalid');
    expect(mockRegistryStepService.publishRegistrySnapshot).not.toHaveBeenCalled();
  });

  it('records the current core failure and writes a V2 ack', async () => {
    const result = await steps.recordPublicationExecutionFailureStep(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: { owner: 'core', phase: 'plan_objects' },
        failure: safeFailure,
      }),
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
    const result = await steps.recordPublicationExecutionFailureStep(persisted);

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

  it('strips same-version additive fields before executing current inputs', async () => {
    const current = publicationWorkflowClaimedStepInputCodec.encode({
      ...input,
      generation,
    });
    const result = await steps.planPublicationObjectsStep({
      ...current,
      futureRootField: 'ignored',
      data: { ...current.data, futureDataField: 'ignored' },
    });

    expect(mockStepService.planObjects).toHaveBeenCalledWith({
      ...input,
      generation,
      workflowRunId,
    });
    expect(result).toEqual(
      publicationWorkflowPlanStepOutputCodec.encode({
        status: 'completed',
        value: { assetObjectCount: 2 },
      }),
    );
  });

  it('fails closed on a future claimed-step input before service work', async () => {
    await expect(steps.planPublicationObjectsStep({
      schemaVersion: 2,
      data: { ...input, generation },
    })).rejects.toThrow('Publication Workflow claimed step input is invalid');
    expect(mockStepService.planObjects).not.toHaveBeenCalled();
  });
});
