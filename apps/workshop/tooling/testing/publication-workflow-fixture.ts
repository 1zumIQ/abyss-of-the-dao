import { vi, type Mocked } from 'vitest';

import type {
  PublicationWorkflowClaimResult,
  WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import {
  installWorkshopPublicationWorkflowStepService,
} from './publication-workflow-step-service';

export const publicationWorkflowTestInput = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});

export const publicationWorkflowTestReleaseId =
  '019b1022-8a8e-7a86-96e8-3d458ac37103';
export const publicationWorkflowTestGeneration = 7;
export const publicationWorkflowTestArtifactSha256 = 'a'.repeat(64);

export const publicationWorkflowTestRetryableFailure = Object.freeze({
  failure: Object.freeze({
    code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
    classification: 'infrastructure' as const,
    retryable: true,
    safeMessage: 'Publication infrastructure is temporarily unavailable',
  }),
});

export type PublicationWorkflowTestPhase =
  | 'register_attempt'
  | 'plan_objects'
  | 'publish_assets'
  | 'build_artifact'
  | 'finalize_publication'
  | 'record_execution_failure';

export type PublicationWorkflowTestContext = Readonly<{
  service: Mocked<WorkshopPublicationWorkflowStepService>;
  order: PublicationWorkflowTestPhase[];
}>;

export function installPublicationWorkflowTestContext(options: Readonly<{
  claim?: PublicationWorkflowClaimResult;
}> = {}): PublicationWorkflowTestContext {
  const order: PublicationWorkflowTestPhase[] = [];
  const service = {
    registerAndClaimAttempt: vi.fn(async () => {
      order.push('register_attempt');
      return options.claim ?? {
        status: 'acquired' as const,
        generation: publicationWorkflowTestGeneration,
      };
    }),
    planObjects: vi.fn(async () => {
      order.push('plan_objects');
      return { assetObjectCount: 2 };
    }),
    publishAssets: vi.fn(async () => {
      order.push('publish_assets');
      return { verifiedCount: 2 };
    }),
    buildAndPublishArtifact: vi.fn(async () => {
      order.push('build_artifact');
      return {
        artifactSha256: publicationWorkflowTestArtifactSha256,
        byteLength: 512,
      };
    }),
    finalizePublication: vi.fn(async () => {
      order.push('finalize_publication');
      return {
        releaseId: publicationWorkflowTestReleaseId,
        changed: true,
      };
    }),
    classifyFailure: vi.fn(() => publicationWorkflowTestRetryableFailure),
    recordExecutionFailure: vi.fn(async () => {
      order.push('record_execution_failure');
    }),
  } as Mocked<WorkshopPublicationWorkflowStepService>;

  installWorkshopPublicationWorkflowStepService(service);
  return Object.freeze({ service, order });
}
