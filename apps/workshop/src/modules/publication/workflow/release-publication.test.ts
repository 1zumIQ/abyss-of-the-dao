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
    value: Object.freeze({ assetObjectCount: 2, artifactSha256, byteLength: 512 }),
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
  mockRecordFailureStep,
  mockRegisterStep,
  mockReportTerminalFailureStep,
  mockSleep,
} = vi.hoisted(() => ({
  mockRegisterStep: vi.fn(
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
  mockSleep: vi.fn(async (_duration: number): Promise<void> => undefined),
}));

vi.mock('workflow', () => ({
  FatalError: class FatalError extends Error {},
  sleep: mockSleep,
}));

vi.mock('./steps', () => ({
  registerPublicationAttemptStep: mockRegisterStep,
  listUnverifiedPublicationAssetsStep: mockAssetWorkStep,
  publishPublicationAssetStep: mockAssetsStep,
  buildPublicationArtifactStep: mockArtifactStep,
  prepareRegistryPublicationStep: mockPrepareStep,
  publishRegistrySnapshotStep: mockPublishRegistryStep,
  recordPublicationExecutionFailureStep: mockRecordFailureStep,
  reportPublicationWorkflowFailureStep: mockReportTerminalFailureStep,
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
    mockAssetWorkStep,
    mockAssetsStep,
    mockArtifactStep,
    mockPrepareStep,
    mockPublishRegistryStep,
    mockRecordFailureStep,
    mockReportTerminalFailureStep,
    mockSleep,
  ]) step.mockReset();
  setCurrentStepOutputs();
  mockReportTerminalFailureStep.mockResolvedValue(true);
});

describe('release publication durable orchestration', () => {
  it('decodes additive resumed outputs and writes current single-argument inputs/results', async () => {
    mockRegisterStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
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
    mockArtifactStep.mockResolvedValue(publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'completed',
      value: {
        assetObjectCount: boundedObjectIds.length,
        artifactSha256,
        byteLength: 512,
      },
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

  it('stops an artifact build failure before any asset or Registry work', async () => {
    mockArtifactStep.mockResolvedValue(
      publicationWorkflowArtifactStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(mockArtifactStep).toHaveBeenCalledOnce();
    expect(mockAssetWorkStep).not.toHaveBeenCalled();
    expect(mockAssetsStep).not.toHaveBeenCalled();
    expect(mockPrepareStep).not.toHaveBeenCalled();
    expect(mockPublishRegistryStep).not.toHaveBeenCalled();
  });

  it.each([
    ['claim', mockRegisterStep, completedOutcomes.claim, mockArtifactStep, 2],
    ['artifact', mockArtifactStep, completedOutcomes.artifact, mockAssetWorkStep, 2],
    ['asset work', mockAssetWorkStep, completedOutcomes.assetWork, mockAssetsStep, 2],
    ['assets', mockAssetsStep, completedOutcomes.assets, mockPrepareStep, 2],
    ['prepare', mockPrepareStep, completedOutcomes.prepare, mockPublishRegistryStep, 2],
    ['publish', mockPublishRegistryStep, completedOutcomes.publish, mockRecordFailureStep, 3],
  ] as const)(
    'fails closed before later work for a future %s output',
    async (_phase, step, data, nextStep, schemaVersion) => {
      step.mockResolvedValue({ schemaVersion, data });

      await expect(releasePublicationWorkflow(
        publicationWorkflowInputCodec.encode(input),
      )).rejects.toThrow('Publication Workflow durable boundary is invalid');
      expect(nextStep).not.toHaveBeenCalled();
      expect(mockRecordFailureStep).not.toHaveBeenCalled();
      expect(mockReportTerminalFailureStep)
        .toHaveBeenCalledExactlyOnceWith({
          kind: 'PublicationWorkflowRuntimeError',
          code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
        });
    },
  );

  it('rejects a malformed resumed value before the next step', async () => {
    mockArtifactStep.mockResolvedValue({
      schemaVersion: 1,
      data: {
        status: 'completed',
        value: { assetObjectCount: 'two', artifactSha256, byteLength: 512 },
      },
    });

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication Workflow durable boundary is invalid');
    expect(mockAssetsStep).not.toHaveBeenCalled();
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('records a decoded core failure through current envelopes', async () => {
    mockArtifactStep.mockResolvedValue(publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'failed',
      failure: safeFailure,
    }));

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(mockRecordFailureStep).toHaveBeenCalledWith(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: { owner: 'core', phase: 'build_artifact' },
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

  it('durably waits for Registry publication beyond the step retry budget', async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      mockPublishRegistryStep.mockResolvedValueOnce(
        publicationWorkflowPublishRegistryStepOutputCodec.encode({
          status: 'waiting',
          retryAfterMs: 60_000,
        }),
      );
    }

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toMatchObject({
      schemaVersion: 1,
      data: { status: 'succeeded' },
    });

    expect(mockPublishRegistryStep).toHaveBeenCalledTimes(6);
    expect(mockSleep).toHaveBeenCalledTimes(5);
    expect(mockSleep).toHaveBeenCalledWith(60_000);
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('resumes a shipped V1 Registry publish step result', async () => {
    mockPublishRegistryStep.mockResolvedValue({
      schemaVersion: 1,
      data: completedOutcomes.publish,
    });

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toMatchObject({
      schemaVersion: 1,
      data: { status: 'succeeded' },
    });

    expect(mockPublishRegistryStep).toHaveBeenCalledOnce();
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('durably waits until Registry failure reconciliation owns the FIFO head', async () => {
    mockPublishRegistryStep.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      mockRecordFailureStep.mockResolvedValueOnce(
        publicationWorkflowFailureRecordStepResultCodec.encode({
          status: 'waiting',
          retryAfterMs: 60_000,
        }),
      );
    }

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(mockRecordFailureStep).toHaveBeenCalledTimes(6);
    expect(mockSleep).toHaveBeenCalledTimes(5);
    expect(mockSleep).toHaveBeenCalledWith(60_000);
  });

  it('resumes a shipped V1 Registry failure-record result', async () => {
    mockPublishRegistryStep.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    mockRecordFailureStep.mockResolvedValue({
      schemaVersion: 1,
      data: { status: 'recorded' },
    });

    await expect(releasePublicationWorkflow(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(mockRecordFailureStep).toHaveBeenCalledOnce();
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
    mockArtifactStep.mockResolvedValue({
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
