import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowAssetWorkStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowPrepareRegistryStepOutputCodec,
  publicationWorkflowPublishRegistryStepInputCodec,
  publicationWorkflowPublishRegistryStepOutputCodec,
  publicationWorkflowResultCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
} from '@/modules/publication/domain';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
const registryRequestId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const assetObjectIds = Object.freeze([
  '019b1022-8a8e-7a86-96e8-3d458ac37105',
  '019b1022-8a8e-7a86-96e8-3d458ac37106',
]);
const workflowRunId = 'run-workshop-workflow-contract';
const generation = 7;
const artifactSha256 = 'a'.repeat(64);
const safeFailure = Object.freeze({
  code: 'PUBLICATION_BUILD_FAILED',
  classification: 'artifact_build' as const,
  retryable: false,
  safeMessage: 'The artifact could not be built safely',
});

const completedOutcomes = Object.freeze({
  claim: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ status: 'acquired' as const, generation }),
  }),
  plan: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ assetObjectCount: 2 }),
  }),
  assetWork: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ objectIds: [...assetObjectIds] }),
  }),
  assets: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ verifiedCount: 1 }),
  }),
  artifact: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ artifactSha256, byteLength: 512 }),
  }),
  prepare: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({
      fence: Object.freeze({ ...input, generation, workflowRunId }),
      registryRequestId,
    }),
  }),
  publish: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({
      releaseId,
      changed: true,
      recovery: 'committed' as const,
    }),
  }),
});

const {
  mockArtifactStep,
  mockAssetWorkStep,
  mockAssetsStep,
  mockPrepareStep,
  mockPublishRegistryStep,
  mockPlanStep,
  mockRecordFailureStep,
  mockRegisterStep,
  mockReportTerminalFailureStep,
} = vi.hoisted(() => ({
  mockRegisterStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockPlanStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockAssetWorkStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockAssetsStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockArtifactStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockPrepareStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockPublishRegistryStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockRecordFailureStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockReportTerminalFailureStep: vi.fn(
    async (..._arguments: unknown[]): Promise<boolean> => true,
  ),
}));

vi.mock('workflow', () => ({
  FatalError: class FatalError extends Error {},
}));

vi.mock('./steps', () => ({
  registerPublicationAttemptStep: mockRegisterStep,
  planPublicationObjectsStep: mockPlanStep,
  listUnverifiedPublicationAssetsStep: mockAssetWorkStep,
  publishPublicationAssetStep: mockAssetsStep,
  buildPublicationArtifactStep: mockArtifactStep,
  prepareRegistryPublicationStep: mockPrepareStep,
  publishRegistrySnapshotStep: mockPublishRegistryStep,
  recordPublicationExecutionFailureStep: mockRecordFailureStep,
  reportPublicationWorkflowTerminalFailureStep: mockReportTerminalFailureStep,
}));

let releasePublicationWorkflow: typeof import(
  './release-publication'
).releasePublicationWorkflow;

beforeAll(async () => {
  ({ releasePublicationWorkflow } = await import('./release-publication'));
});

function withResumeAdditions<Data>(envelope: Readonly<{
  schemaVersion: number;
  data: Data;
}>) {
  return {
    ...envelope,
    resumeRootField: 'ignored',
    data: { ...envelope.data, resumeDataField: 'ignored' },
  };
}

function setCurrentStepOutputs(): void {
  mockRegisterStep.mockResolvedValue(
    publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
  );
  mockPlanStep.mockResolvedValue(
    publicationWorkflowPlanStepOutputCodec.encode(completedOutcomes.plan),
  );
  mockAssetWorkStep.mockResolvedValue(
    publicationWorkflowAssetWorkStepOutputCodec.encode(
      completedOutcomes.assetWork,
    ),
  );
  mockAssetsStep.mockResolvedValue(
    publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
  );
  mockArtifactStep.mockResolvedValue(
    publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
  );
  mockPrepareStep.mockResolvedValue(
    publicationWorkflowPrepareRegistryStepOutputCodec.encode(completedOutcomes.prepare),
  );
  mockPublishRegistryStep.mockResolvedValue(
    publicationWorkflowPublishRegistryStepOutputCodec.encode(completedOutcomes.publish),
  );
  mockRecordFailureStep.mockResolvedValue(
    publicationWorkflowFailureRecordStepResultCodec.encode({ status: 'recorded' }),
  );
}

beforeEach(() => {
  for (const step of [
    mockRegisterStep,
    mockPlanStep,
    mockAssetWorkStep,
    mockAssetsStep,
    mockArtifactStep,
    mockPrepareStep,
    mockPublishRegistryStep,
    mockRecordFailureStep,
    mockReportTerminalFailureStep,
  ]) step.mockReset();
  setCurrentStepOutputs();
  mockReportTerminalFailureStep.mockResolvedValue(true);
});

describe('release publication durable orchestration', () => {
  it('decodes additive resumed outputs and writes current single-argument inputs/results', async () => {
    mockRegisterStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
    ));
    mockPlanStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPlanStepOutputCodec.encode(completedOutcomes.plan),
    ));
    mockAssetWorkStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowAssetWorkStepOutputCodec.encode(
        completedOutcomes.assetWork,
      ),
    ));
    mockAssetsStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
    ));
    mockArtifactStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
    ));
    mockPrepareStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode(
        completedOutcomes.prepare,
      ),
    ));
    mockPublishRegistryStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPublishRegistryStepOutputCodec.encode(
        completedOutcomes.publish,
      ),
    ));

    const currentInput = publicationWorkflowInputCodec.encode(input);
    await expect(releasePublicationWorkflow(withResumeAdditions(currentInput))).resolves.toEqual(
      publicationWorkflowResultCodec.encode({
        status: 'succeeded',
        releaseId,
        changed: true,
        assetObjectCount: 2,
        verifiedAssetCount: 2,
        artifactSha256,
        artifactByteLength: 512,
      }),
    );

    expect(mockRegisterStep).toHaveBeenCalledWith(currentInput);
    const claimedInput = publicationWorkflowClaimedStepInputCodec.encode({
      ...input,
      generation,
    });
    for (const step of [
      mockPlanStep,
      mockAssetWorkStep,
      mockArtifactStep,
      mockPrepareStep,
    ]) {
      expect(step).toHaveBeenCalledWith(claimedInput);
      expect(step.mock.calls[0]).toHaveLength(1);
    }
    expect(mockAssetsStep).toHaveBeenCalledTimes(2);
    assetObjectIds.forEach((objectId, index) => {
      expect(mockAssetsStep).toHaveBeenNthCalledWith(
        index + 1,
        publicationWorkflowAssetWorkStepInputCodec.encode({
          ...input,
          generation,
          objectId,
        }),
      );
    });
    expect(mockPublishRegistryStep).toHaveBeenCalledWith(
      publicationWorkflowPublishRegistryStepInputCodec.encode(
        completedOutcomes.prepare.value,
      ),
    );
    expect(mockPublishRegistryStep.mock.calls[0]).toHaveLength(1);
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('never schedules more than the bounded number of asset steps concurrently', async () => {
    const boundedObjectIds = Array.from(
      { length: 5 },
      (_, index) => `019b1022-8a8e-7a86-96e8-3d458ac3712${index}`,
    );
    let active = 0;
    let maximumActive = 0;
    mockPlanStep.mockResolvedValue(publicationWorkflowPlanStepOutputCodec.encode({
      status: 'completed',
      value: { assetObjectCount: boundedObjectIds.length },
    }));
    mockAssetWorkStep.mockResolvedValue(
      publicationWorkflowAssetWorkStepOutputCodec.encode({
        status: 'completed',
        value: { objectIds: boundedObjectIds },
      }),
    );
    mockAssetsStep.mockImplementation(async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      try {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 5);
        });
        return publicationWorkflowAssetStepOutputCodec.encode({
          status: 'completed',
          value: { verifiedCount: 1 },
        });
      } finally {
        active -= 1;
      }
    });

    await releasePublicationWorkflow(publicationWorkflowInputCodec.encode(input));

    expect(mockAssetsStep).toHaveBeenCalledTimes(boundedObjectIds.length);
    expect(maximumActive).toBe(PUBLICATION_ASSET_WORK_CONCURRENCY);
  });

  it('migrates historical V0 core outcomes without mutating their durable identity', async () => {
    const legacyOutcomes = structuredClone(completedOutcomes);
    mockRegisterStep.mockResolvedValue(legacyOutcomes.claim);
    mockPlanStep.mockResolvedValue(legacyOutcomes.plan);
    mockAssetsStep.mockResolvedValue(legacyOutcomes.assets);
    mockArtifactStep.mockResolvedValue(legacyOutcomes.artifact);

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toEqual(publicationWorkflowResultCodec.encode({
      status: 'succeeded',
      releaseId,
      changed: true,
      assetObjectCount: 2,
      verifiedAssetCount: 2,
      artifactSha256,
      artifactByteLength: 512,
    }));
    expect(legacyOutcomes).toEqual(completedOutcomes);
  });

  it.each([
    ['claim', mockRegisterStep, completedOutcomes.claim, mockPlanStep],
    ['plan', mockPlanStep, completedOutcomes.plan, mockAssetWorkStep],
    ['asset work', mockAssetWorkStep, completedOutcomes.assetWork, mockAssetsStep],
    ['assets', mockAssetsStep, completedOutcomes.assets, mockArtifactStep],
    ['artifact', mockArtifactStep, completedOutcomes.artifact, mockPrepareStep],
    ['prepare', mockPrepareStep, completedOutcomes.prepare, mockPublishRegistryStep],
    ['publish', mockPublishRegistryStep, completedOutcomes.publish, mockRecordFailureStep],
  ] as const)(
    'fails closed before later work for a future %s output',
    async (_phase, step, data, nextStep) => {
      step.mockResolvedValue({ schemaVersion: 2, data });

      await expect(releasePublicationWorkflow(
        publicationWorkflowInputCodec.encode(input),
      )).rejects.toThrow('Publication Workflow durable boundary is invalid');
      expect(nextStep).not.toHaveBeenCalled();
      expect(mockRecordFailureStep).not.toHaveBeenCalled();
      expect(mockReportTerminalFailureStep)
        .toHaveBeenCalledExactlyOnceWith({ kind: 'UnknownFailure' });
    },
  );

  it('rejects a malformed resumed value before the next step', async () => {
    mockPlanStep.mockResolvedValue({
      schemaVersion: 1,
      data: {
        status: 'completed',
        value: { assetObjectCount: 'two' },
      },
    });

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication Workflow durable boundary is invalid');
    expect(mockAssetsStep).not.toHaveBeenCalled();
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('records a decoded failure through one current envelope and accepts a V0 void ack', async () => {
    mockPlanStep.mockResolvedValue(publicationWorkflowPlanStepOutputCodec.encode({
      status: 'failed',
      failure: safeFailure,
    }));
    mockRecordFailureStep.mockResolvedValue(undefined);

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(mockRecordFailureStep).toHaveBeenCalledWith(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: { owner: 'core', phase: 'plan_objects' },
        failure: safeFailure,
      }),
    );
    expect(mockRecordFailureStep.mock.calls[0]).toHaveLength(1);
    expect(mockAssetsStep).not.toHaveBeenCalled();
  });

  it('records a Registry preparation failure before any pointer publication', async () => {
    mockPrepareStep.mockResolvedValue(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(mockRecordFailureStep).toHaveBeenCalledWith(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: {
          owner: 'registry',
          phase: 'prepare_registry_publication',
          registryRequestId: null,
        },
        failure: safeFailure,
      }),
    );
    expect(mockPublishRegistryStep).not.toHaveBeenCalled();
  });

  it('rejects recovered success outside the pointer publication phase', async () => {
    mockPrepareStep.mockResolvedValue(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    mockRecordFailureStep.mockResolvedValue(
      publicationWorkflowFailureRecordStepResultCodec.encode({
        status: 'recovered_succeeded',
        value: {
          releaseId,
          changed: true,
          recovery: 'recovered',
        },
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication failure recovery is invalid for this phase');
    expect(mockPublishRegistryStep).not.toHaveBeenCalled();
  });

  it('records a proven pre-CAS publish failure and stops safely', async () => {
    mockPublishRegistryStep.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(mockRecordFailureStep).toHaveBeenCalledWith(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: {
          owner: 'registry',
          phase: 'publish_registry_snapshot',
          registryRequestId,
        },
        failure: safeFailure,
      }),
    );
  });

  it('completes when failure reconciliation recovers an already-switched pointer', async () => {
    mockPublishRegistryStep.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    mockRecordFailureStep.mockResolvedValue(
      publicationWorkflowFailureRecordStepResultCodec.encode({
        status: 'recovered_succeeded',
        value: {
          releaseId,
          changed: true,
          recovery: 'recovered',
        },
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toEqual(publicationWorkflowResultCodec.encode({
      status: 'succeeded',
      releaseId,
      changed: true,
      assetObjectCount: 2,
      verifiedAssetCount: 2,
      artifactSha256,
      artifactByteLength: 512,
    }));
  });

  it('rejects a prepared fence that is not bound to the claimed attempt', async () => {
    mockPrepareStep.mockResolvedValue(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'completed',
        value: {
          ...completedOutcomes.prepare.value,
          fence: {
            ...completedOutcomes.prepare.value.fence,
            generation: generation + 1,
          },
        },
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Registry publication preparation fence is invalid');
    expect(mockPublishRegistryStep).not.toHaveBeenCalled();
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('does not persist a malformed failed outcome', async () => {
    mockPlanStep.mockResolvedValue({
      schemaVersion: 1,
      data: {
        status: 'failed',
        failure: { ...safeFailure, providerDetail: 'secret' },
      },
    });

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication Workflow durable boundary is invalid');
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });
});
