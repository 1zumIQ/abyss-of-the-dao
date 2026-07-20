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
  publicationWorkflowClaimedStepInputCodec,
  publicationWorkflowFailureRecordStepResultCodec,
  publicationWorkflowFinalizeStepOutputCodec,
  publicationWorkflowPlanStepOutputCodec,
  type WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';

const input = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});
const generation = 7;
const artifactSha256 = 'a'.repeat(64);

const {
  mockStepService,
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
    publishAssets: vi.fn(),
    buildAndPublishArtifact: vi.fn(),
    finalizePublication: vi.fn(),
    classifyFailure: vi.fn(),
    recordExecutionFailure: vi.fn(),
  } as Mocked<WorkshopPublicationWorkflowStepService>,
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
}));

let steps: typeof import('./steps');

beforeAll(async () => {
  steps = await import('./steps');
});

beforeEach(() => {
  for (const method of Object.values(mockStepService)) method.mockReset();
  mockStepService.planObjects.mockResolvedValue({ assetObjectCount: 2 });
  mockStepService.publishAssets.mockResolvedValue({ verifiedCount: 2 });
  mockStepService.buildAndPublishArtifact.mockResolvedValue({
    artifactSha256,
    byteLength: 512,
  });
  mockStepService.finalizePublication.mockResolvedValue({
    releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
    changed: true,
  });
  mockStepService.recordExecutionFailure.mockResolvedValue(undefined);
});

describe('publication Workflow durable step boundaries', () => {
  it.each([
    {
      name: 'plan',
      run: () => steps.planPublicationObjectsStep.apply(
        undefined,
        [input, generation],
      ),
      service: () => mockStepService.planObjects,
      expected: publicationWorkflowPlanStepOutputCodec.encode({
        status: 'completed',
        value: { assetObjectCount: 2 },
      }),
    },
    {
      name: 'assets',
      run: () => steps.publishPublicationAssetsStep.apply(
        undefined,
        [input, generation],
      ),
      service: () => mockStepService.publishAssets,
      expected: publicationWorkflowAssetStepOutputCodec.encode({
        status: 'completed',
        value: { verifiedCount: 2 },
      }),
    },
    {
      name: 'artifact',
      run: () => steps.buildPublicationArtifactStep.apply(
        undefined,
        [input, generation],
      ),
      service: () => mockStepService.buildAndPublishArtifact,
      expected: publicationWorkflowArtifactStepOutputCodec.encode({
        status: 'completed' as const,
        value: { artifactSha256, byteLength: 512 },
      }),
    },
    {
      name: 'finalize',
      run: () => steps.finalizePublicationStep.apply(
        undefined,
        [input, generation],
      ),
      service: () => mockStepService.finalizePublication,
      expected: publicationWorkflowFinalizeStepOutputCodec.encode({
        status: 'completed' as const,
        value: {
          releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
          changed: true,
        },
      }),
    },
  ])(
    'replays V0 apply-style arguments for the $name step and writes V1',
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

  it('replays the V0 three-argument failure step and writes a V1 ack', async () => {
    const result = await steps.recordPublicationExecutionFailureStep.apply(
      undefined,
      [input, generation, safeFailure],
    );

    expect(mockStepService.recordExecutionFailure).toHaveBeenCalledWith({
      address: { ...input, generation, workflowRunId },
      failure: safeFailure,
    });
    expect(result).toEqual(
      publicationWorkflowFailureRecordStepResultCodec.encode({ recorded: true }),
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
