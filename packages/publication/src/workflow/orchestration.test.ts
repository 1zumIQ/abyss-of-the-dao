import { beforeEach, describe, expect, it, vi } from 'vitest';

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
  publicationWorkflowSealRegistryStepOutputCodec,
  PUBLICATION_ASSET_WORK_CONCURRENCY,
} from '@daoyuan/publication/domain';

import {
  runReleasePublicationWorkflow,
  type PublicationWorkflowSteps,
} from './orchestration';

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
  seal: Object.freeze({
    status: 'completed' as const,
    value: null,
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

const steps = {
  fatal: vi.fn((message: string): never => {
    throw new Error(message);
  }),
  registerAttempt: vi.fn<(input: unknown) => Promise<unknown>>(),
  listAssets: vi.fn<(input: unknown) => Promise<unknown>>(),
  publishAsset: vi.fn<(input: unknown, objectId: string) => Promise<unknown>>(),
  buildArtifact: vi.fn<(input: unknown) => Promise<unknown>>(),
  prepareRegistry: vi.fn<(input: unknown) => Promise<unknown>>(),
  sealRegistry: vi.fn<(input: unknown) => Promise<unknown>>(),
  commitRegistry: vi.fn<(input: unknown) => Promise<unknown>>(),
  recordFailure: vi.fn<(input: unknown) => Promise<unknown>>(),
  waitForRegistry: vi.fn<(retryAfterMs: number) => Promise<void>>(),
  refreshConsumerPages: vi.fn<(registryRequestId?: string) => Promise<void>>(),
} satisfies PublicationWorkflowSteps;

function run(persistedInput: unknown) {
  return runReleasePublicationWorkflow(persistedInput, steps);
}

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

beforeEach(() => {
  for (const step of Object.values(steps)) step.mockReset();
  steps.registerAttempt.mockResolvedValue(
    publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
  );
  steps.listAssets.mockResolvedValue(
    publicationWorkflowAssetWorkStepOutputCodec.encode(
      completedOutcomes.assetWork,
    ),
  );
  steps.publishAsset.mockResolvedValue(
    publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
  );
  steps.buildArtifact.mockResolvedValue(
    publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
  );
  steps.prepareRegistry.mockResolvedValue(
    publicationWorkflowPrepareRegistryStepOutputCodec.encode(completedOutcomes.prepare),
  );
  steps.sealRegistry.mockResolvedValue(
    publicationWorkflowSealRegistryStepOutputCodec.encode(completedOutcomes.seal),
  );
  steps.commitRegistry.mockResolvedValue(
    publicationWorkflowPublishRegistryStepOutputCodec.encode(completedOutcomes.publish),
  );
  steps.recordFailure.mockResolvedValue(
    publicationWorkflowFailureRecordStepResultCodec.encode({ status: 'recorded' }),
  );
  steps.waitForRegistry.mockResolvedValue(undefined);
  steps.refreshConsumerPages.mockResolvedValue(undefined);
});

describe('release publication orchestration', () => {
  it('decodes additive resumed outputs and writes current step inputs/results', async () => {
    steps.registerAttempt.mockResolvedValue(withResumeAdditions(
      publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
    ));
    steps.listAssets.mockResolvedValue(withResumeAdditions(
      publicationWorkflowAssetWorkStepOutputCodec.encode(
        completedOutcomes.assetWork,
      ),
    ));
    steps.publishAsset.mockResolvedValue(withResumeAdditions(
      publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
    ));
    steps.buildArtifact.mockResolvedValue(withResumeAdditions(
      publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
    ));
    steps.prepareRegistry.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode(
        completedOutcomes.prepare,
      ),
    ));
    steps.sealRegistry.mockResolvedValue(withResumeAdditions(
      publicationWorkflowSealRegistryStepOutputCodec.encode(completedOutcomes.seal),
    ));
    steps.commitRegistry.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPublishRegistryStepOutputCodec.encode(
        completedOutcomes.publish,
      ),
    ));

    const currentInput = publicationWorkflowInputCodec.encode(input);
    await expect(run(withResumeAdditions(currentInput))).resolves.toEqual(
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

    expect(steps.registerAttempt).toHaveBeenCalledExactlyOnceWith(currentInput);
    const claimedInput = publicationWorkflowClaimedStepInputCodec.encode({
      ...input,
      generation,
    });
    for (const step of [
      steps.listAssets,
      steps.buildArtifact,
      steps.prepareRegistry,
    ]) {
      expect(step).toHaveBeenCalledExactlyOnceWith(claimedInput);
    }
    expect(steps.publishAsset).toHaveBeenCalledTimes(2);
    assetObjectIds.forEach((objectId, index) => {
      expect(steps.publishAsset).toHaveBeenNthCalledWith(
        index + 1,
        publicationWorkflowAssetWorkStepInputCodec.encode({
          ...input,
          generation,
          objectId,
        }),
        objectId,
      );
    });
    for (const step of [steps.sealRegistry, steps.commitRegistry]) {
      expect(step).toHaveBeenCalledExactlyOnceWith(
        publicationWorkflowPublishRegistryStepInputCodec.encode(
          completedOutcomes.prepare.value,
        ),
      );
    }
    expect(steps.recordFailure).not.toHaveBeenCalled();
    expect(steps.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith(registryRequestId);
  });

  it('never schedules more than the bounded number of asset steps concurrently', async () => {
    const boundedObjectIds = Array.from(
      { length: PUBLICATION_ASSET_WORK_CONCURRENCY * 2 + 1 },
      (_, index) => `019b1022-8a8e-7a86-96e8-${index.toString(16).padStart(12, '0')}`,
    );
    let active = 0;
    let maximumActive = 0;
    steps.buildArtifact.mockResolvedValue(publicationWorkflowArtifactStepOutputCodec.encode({
      status: 'completed',
      value: {
        assetObjectCount: boundedObjectIds.length,
        artifactSha256,
        byteLength: 512,
      },
    }));
    steps.listAssets.mockResolvedValue(
      publicationWorkflowAssetWorkStepOutputCodec.encode({
        status: 'completed',
        value: { objectIds: boundedObjectIds },
      }),
    );
    steps.publishAsset.mockImplementation(async () => {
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

    await run(publicationWorkflowInputCodec.encode(input));

    expect(steps.publishAsset).toHaveBeenCalledTimes(boundedObjectIds.length);
    expect(maximumActive).toBe(8);
  });

  it('stops an artifact build failure before any asset or Registry work', async () => {
    steps.buildArtifact.mockResolvedValue(
      publicationWorkflowArtifactStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(steps.buildArtifact).toHaveBeenCalledOnce();
    expect(steps.recordFailure).toHaveBeenCalledExactlyOnceWith(
      publicationWorkflowFailureStepInputCodec.encode({
        ...input,
        generation,
        phase: { owner: 'core', phase: 'build_artifact' },
        failure: safeFailure,
      }),
    );
    expect(steps.listAssets).not.toHaveBeenCalled();
    expect(steps.publishAsset).not.toHaveBeenCalled();
    expect(steps.prepareRegistry).not.toHaveBeenCalled();
    expect(steps.sealRegistry).not.toHaveBeenCalled();
    expect(steps.commitRegistry).not.toHaveBeenCalled();
    expect(steps.refreshConsumerPages).not.toHaveBeenCalled();
  });

  it.each([
    ['claim', steps.registerAttempt, completedOutcomes.claim, steps.buildArtifact, 2],
    ['artifact', steps.buildArtifact, completedOutcomes.artifact, steps.listAssets, 2],
    ['asset work', steps.listAssets, completedOutcomes.assetWork, steps.publishAsset, 2],
    ['assets', steps.publishAsset, completedOutcomes.assets, steps.prepareRegistry, 2],
    ['prepare', steps.prepareRegistry, completedOutcomes.prepare, steps.sealRegistry, 2],
    ['publish', steps.commitRegistry, completedOutcomes.publish, steps.recordFailure, 3],
  ] as const)(
    'fails closed before later work for a future %s output',
    async (_phase, step, data, nextStep, schemaVersion) => {
      step.mockResolvedValue({ schemaVersion, data });

      await expect(run(
        publicationWorkflowInputCodec.encode(input),
      )).rejects.toThrow('Publication Workflow durable boundary is invalid');
      expect(steps.fatal).toHaveBeenCalledWith(
        'Publication Workflow durable boundary is invalid',
        // The rejected future version stays diagnosable through its issues.
        expect.objectContaining({ name: 'ZodError' }),
      );
      expect(nextStep).not.toHaveBeenCalled();
      expect(steps.recordFailure).not.toHaveBeenCalled();
      expect(steps.refreshConsumerPages).not.toHaveBeenCalled();
    },
  );

  it('rejects a malformed resumed value before the next step', async () => {
    steps.buildArtifact.mockResolvedValue({
      schemaVersion: 1,
      data: {
        status: 'completed',
        value: { assetObjectCount: 'two', artifactSha256, byteLength: 512 },
      },
    });

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication Workflow durable boundary is invalid');
    expect(steps.publishAsset).not.toHaveBeenCalled();
    expect(steps.recordFailure).not.toHaveBeenCalled();
  });

  it('rejects a future persisted seal before committing the Registry', async () => {
    steps.sealRegistry.mockResolvedValue({ schemaVersion: 2, data: completedOutcomes.seal });

    await expect(run(publicationWorkflowInputCodec.encode(input)))
      .rejects.toMatchObject({ name: 'ZodError' });

    expect(steps.commitRegistry).not.toHaveBeenCalled();
    expect(steps.recordFailure).not.toHaveBeenCalled();
    expect(steps.refreshConsumerPages).not.toHaveBeenCalled();
  });

  it('records a Registry preparation failure before any pointer publication', async () => {
    steps.prepareRegistry.mockResolvedValue(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(steps.recordFailure).toHaveBeenCalledWith(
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
    expect(steps.sealRegistry).not.toHaveBeenCalled();
    expect(steps.commitRegistry).not.toHaveBeenCalled();
  });

  it('rejects recovered success outside the pointer publication phase', async () => {
    steps.prepareRegistry.mockResolvedValue(
      publicationWorkflowPrepareRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    steps.recordFailure.mockResolvedValue(
      publicationWorkflowFailureRecordStepResultCodec.encode({
        status: 'recovered_succeeded',
        value: {
          releaseId,
          changed: true,
          recovery: 'recovered',
        },
      }),
    );

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication failure recovery is invalid for this phase');
    expect(steps.sealRegistry).not.toHaveBeenCalled();
    expect(steps.commitRegistry).not.toHaveBeenCalled();
  });

  it.each([
    ['seal', steps.sealRegistry, publicationWorkflowSealRegistryStepOutputCodec],
    ['commit', steps.commitRegistry, publicationWorkflowPublishRegistryStepOutputCodec],
  ] as const)('records a proven pre-CAS %s failure and stops safely', async (phase, step, codec) => {
    step.mockResolvedValue(
      codec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');
    expect(steps.recordFailure).toHaveBeenCalledWith(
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
    if (phase === 'seal') expect(steps.commitRegistry).not.toHaveBeenCalled();
    expect(steps.refreshConsumerPages).not.toHaveBeenCalled();
  });

  it.each([
    ['seal', steps.sealRegistry, publicationWorkflowSealRegistryStepOutputCodec],
    ['commit', steps.commitRegistry, publicationWorkflowPublishRegistryStepOutputCodec],
  ] as const)('durably waits for Registry %s beyond the step retry budget', async (phase, step, codec) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      step.mockResolvedValueOnce(
        codec.encode({
          status: 'waiting',
          retryAfterMs: 60_000,
        }),
      );
    }
    if (phase === 'seal') {
      steps.waitForRegistry.mockImplementation(async () => {
        expect(steps.commitRegistry).not.toHaveBeenCalled();
      });
    }

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toMatchObject({
      schemaVersion: 1,
      data: { status: 'succeeded' },
    });

    expect(step).toHaveBeenCalledTimes(6);
    if (phase === 'seal') expect(steps.commitRegistry).toHaveBeenCalledOnce();
    expect(steps.waitForRegistry).toHaveBeenCalledTimes(5);
    expect(steps.waitForRegistry).toHaveBeenCalledWith(60_000);
    expect(steps.recordFailure).not.toHaveBeenCalled();
  });

  it('resumes a shipped V1 Registry publish step result', async () => {
    steps.commitRegistry.mockResolvedValue({
      schemaVersion: 1,
      data: completedOutcomes.publish,
    });

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).resolves.toMatchObject({
      schemaVersion: 1,
      data: { status: 'succeeded' },
    });

    expect(steps.commitRegistry).toHaveBeenCalledOnce();
    expect(steps.recordFailure).not.toHaveBeenCalled();
  });

  it('durably waits until Registry failure reconciliation owns the FIFO head', async () => {
    steps.commitRegistry.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      steps.recordFailure.mockResolvedValueOnce(
        publicationWorkflowFailureRecordStepResultCodec.encode({
          status: 'waiting',
          retryAfterMs: 60_000,
        }),
      );
    }

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(steps.recordFailure).toHaveBeenCalledTimes(6);
    expect(steps.waitForRegistry).toHaveBeenCalledTimes(5);
    expect(steps.waitForRegistry).toHaveBeenCalledWith(60_000);
  });

  it('resumes a shipped V1 Registry failure-record result', async () => {
    steps.commitRegistry.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    steps.recordFailure.mockResolvedValue({
      schemaVersion: 1,
      data: { status: 'recorded' },
    });

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Release publication failed safely');

    expect(steps.recordFailure).toHaveBeenCalledOnce();
  });

  it('completes when failure reconciliation recovers an already-switched pointer', async () => {
    steps.commitRegistry.mockResolvedValue(
      publicationWorkflowPublishRegistryStepOutputCodec.encode({
        status: 'failed',
        failure: safeFailure,
      }),
    );
    steps.recordFailure.mockResolvedValue(
      publicationWorkflowFailureRecordStepResultCodec.encode({
        status: 'recovered_succeeded',
        value: {
          releaseId,
          changed: true,
          recovery: 'recovered',
        },
      }),
    );

    await expect(run(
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
    expect(steps.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith(registryRequestId);
  });

  it('refreshes a resumed completed publication without inventing a Registry request ID', async () => {
    steps.registerAttempt.mockResolvedValue(publicationWorkflowClaimStepOutputCodec.encode({
      status: 'completed', value: { status: 'terminal', publicationStatus: 'succeeded' },
    }));

    await expect(run(publicationWorkflowInputCodec.encode(input))).resolves.toEqual(
      publicationWorkflowResultCodec.encode({ status: 'terminal', publicationStatus: 'succeeded' }),
    );

    expect(steps.prepareRegistry).not.toHaveBeenCalled();
    expect(steps.refreshConsumerPages).toHaveBeenCalledExactlyOnceWith();
  });

  it('rejects a prepared fence that is not bound to the claimed attempt', async () => {
    steps.prepareRegistry.mockResolvedValue(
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

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Registry publication preparation fence is invalid');
    expect(steps.sealRegistry).not.toHaveBeenCalled();
    expect(steps.commitRegistry).not.toHaveBeenCalled();
    expect(steps.recordFailure).not.toHaveBeenCalled();
  });

  it('does not persist a malformed failed outcome', async () => {
    steps.buildArtifact.mockResolvedValue({
      schemaVersion: 1,
      data: {
        status: 'failed',
        failure: { ...safeFailure, providerDetail: 'secret' },
      },
    });

    await expect(run(
      publicationWorkflowInputCodec.encode(input),
    )).rejects.toThrow('Publication Workflow durable boundary is invalid');
    expect(steps.recordFailure).not.toHaveBeenCalled();
  });
});
