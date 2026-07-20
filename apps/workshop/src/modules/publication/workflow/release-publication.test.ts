import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  publicationWorkflowArtifactStepOutputCodec,
  publicationWorkflowAssetStepOutputCodec,
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowClaimStepOutputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFailureStepInputCodec,
  publicationWorkflowFinalizeStepOutputCodec,
  publicationWorkflowInputCodec,
  publicationWorkflowPlanStepOutputCodec,
  publicationWorkflowResultCodec,
} from '@/modules/publication/domain';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37103';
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
  assets: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ verifiedCount: 2 }),
  }),
  artifact: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ artifactSha256, byteLength: 512 }),
  }),
  finalize: Object.freeze({
    status: 'completed' as const,
    value: Object.freeze({ releaseId, changed: true }),
  }),
});

const {
  mockArtifactStep,
  mockAssetsStep,
  mockFinalizeStep,
  mockPlanStep,
  mockRecordFailureStep,
  mockRegisterStep,
} = vi.hoisted(() => ({
  mockRegisterStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockPlanStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockAssetsStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockArtifactStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockFinalizeStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
  mockRecordFailureStep: vi.fn(
    async (..._arguments: unknown[]): Promise<unknown> => undefined,
  ),
}));

vi.mock('workflow', () => ({
  FatalError: class FatalError extends Error {},
}));

vi.mock('./steps', () => ({
  registerPublicationAttemptStep: mockRegisterStep,
  planPublicationObjectsStep: mockPlanStep,
  publishPublicationAssetsStep: mockAssetsStep,
  buildPublicationArtifactStep: mockArtifactStep,
  finalizePublicationStep: mockFinalizeStep,
  recordPublicationExecutionFailureStep: mockRecordFailureStep,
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
  mockAssetsStep.mockResolvedValue(
    publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
  );
  mockArtifactStep.mockResolvedValue(
    publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
  );
  mockFinalizeStep.mockResolvedValue(
    publicationWorkflowFinalizeStepOutputCodec.encode(completedOutcomes.finalize),
  );
  mockRecordFailureStep.mockResolvedValue(
    publicationWorkflowFailureRecordStepResultCodec.encode({ recorded: true }),
  );
}

beforeEach(() => {
  for (const step of [
    mockRegisterStep,
    mockPlanStep,
    mockAssetsStep,
    mockArtifactStep,
    mockFinalizeStep,
    mockRecordFailureStep,
  ]) step.mockReset();
  setCurrentStepOutputs();
});

describe('release publication durable orchestration', () => {
  it('decodes additive resumed outputs and writes current single-argument inputs/results', async () => {
    mockRegisterStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowClaimStepOutputCodec.encode(completedOutcomes.claim),
    ));
    mockPlanStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowPlanStepOutputCodec.encode(completedOutcomes.plan),
    ));
    mockAssetsStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowAssetStepOutputCodec.encode(completedOutcomes.assets),
    ));
    mockArtifactStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowArtifactStepOutputCodec.encode(completedOutcomes.artifact),
    ));
    mockFinalizeStep.mockResolvedValue(withResumeAdditions(
      publicationWorkflowFinalizeStepOutputCodec.encode(completedOutcomes.finalize),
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
      mockAssetsStep,
      mockArtifactStep,
      mockFinalizeStep,
    ]) {
      expect(step).toHaveBeenCalledWith(claimedInput);
      expect(step.mock.calls[0]).toHaveLength(1);
    }
    expect(mockRecordFailureStep).not.toHaveBeenCalled();
  });

  it('migrates V0 plain step outcomes without mutating their durable identity', async () => {
    const legacyOutcomes = structuredClone(completedOutcomes);
    mockRegisterStep.mockResolvedValue(legacyOutcomes.claim);
    mockPlanStep.mockResolvedValue(legacyOutcomes.plan);
    mockAssetsStep.mockResolvedValue(legacyOutcomes.assets);
    mockArtifactStep.mockResolvedValue(legacyOutcomes.artifact);
    mockFinalizeStep.mockResolvedValue(legacyOutcomes.finalize);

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
    ['plan', mockPlanStep, completedOutcomes.plan, mockAssetsStep],
    ['assets', mockAssetsStep, completedOutcomes.assets, mockArtifactStep],
    ['artifact', mockArtifactStep, completedOutcomes.artifact, mockFinalizeStep],
    ['finalize', mockFinalizeStep, completedOutcomes.finalize, mockRecordFailureStep],
  ] as const)(
    'fails closed before later work for a future %s output',
    async (_phase, step, data, nextStep) => {
      step.mockResolvedValue({ schemaVersion: 2, data });

      await expect(releasePublicationWorkflow(
        publicationWorkflowInputCodec.encode(input),
      )).rejects.toThrow('Publication Workflow durable boundary is invalid');
      expect(nextStep).not.toHaveBeenCalled();
      expect(mockRecordFailureStep).not.toHaveBeenCalled();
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
        failure: safeFailure,
      }),
    );
    expect(mockRecordFailureStep.mock.calls[0]).toHaveLength(1);
    expect(mockAssetsStep).not.toHaveBeenCalled();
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
