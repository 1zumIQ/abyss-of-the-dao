import { vi, type Mocked } from 'vitest';

import type {
  PublicationWorkflowClaimResult,
  WorkshopRegistryPublicationWorkflowStepService,
  WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import {
  installWorkshopRegistryPublicationWorkflowStepService,
  installWorkshopPublicationWorkflowStepService,
} from './workflow-step-service';

export const publicationWorkflowTestInput = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
});

export const publicationWorkflowTestReleaseId =
  '019b1022-8a8e-7a86-96e8-3d458ac37103';
export const publicationWorkflowTestRegistryRequestId =
  '019b1022-8a8e-7a86-96e8-3d458ac37104';
export const publicationWorkflowTestGeneration = 7;
export const publicationWorkflowTestArtifactSha256 = 'a'.repeat(64);
export const publicationWorkflowTestAssetObjectIds = Object.freeze([
  '019b1022-8a8e-7a86-96e8-3d458ac37105',
  '019b1022-8a8e-7a86-96e8-3d458ac37106',
]);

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
  | 'publish_assets'
  | 'build_artifact'
  | 'prepare_registry_publication'
  | 'seal_registry_snapshot'
  | 'commit_registry_snapshot'
  | 'publish_registry_snapshot'
  | 'record_execution_failure';

export type PublicationWorkflowTestContext = Readonly<{
  service: Mocked<WorkshopPublicationWorkflowStepService>;
  registryService: Mocked<WorkshopRegistryPublicationWorkflowStepService>;
  order: PublicationWorkflowTestPhase[];
}>;

export function installPublicationWorkflowTestContext(options: Readonly<{
  claim?: PublicationWorkflowClaimResult;
  assetObjectIds?: readonly string[];
}> = {}): PublicationWorkflowTestContext {
  const order: PublicationWorkflowTestPhase[] = [];
  const assetObjectIds = options.assetObjectIds
    ?? publicationWorkflowTestAssetObjectIds;
  const service = {
    registerAndClaimAttempt: vi.fn(async () => {
      order.push('register_attempt');
      return options.claim ?? {
        status: 'acquired' as const,
        generation: publicationWorkflowTestGeneration,
      };
    }),
    listUnverifiedAssetObjectIds: vi.fn(async () => {
      order.push('publish_assets');
      return { objectIds: [...assetObjectIds] };
    }),
    publishAsset: vi.fn(async () => {
      order.push('publish_assets');
      return { verifiedCount: 1 };
    }),
    buildAndPublishArtifact: vi.fn(async () => {
      order.push('build_artifact');
      return {
        assetObjectCount: assetObjectIds.length,
        artifactSha256: publicationWorkflowTestArtifactSha256,
        byteLength: 512,
      };
    }),
    classifyFailure: vi.fn(() => publicationWorkflowTestRetryableFailure),
    recordExecutionFailure: vi.fn(async () => {
      order.push('record_execution_failure');
    }),
  } as Mocked<WorkshopPublicationWorkflowStepService>;

  const registryService = {
    prepareRegistryPublication: vi.fn(async () => {
      order.push('prepare_registry_publication');
      return { registryRequestId: publicationWorkflowTestRegistryRequestId };
    }),
    sealRegistrySnapshot: vi.fn(async () => {
      order.push('seal_registry_snapshot');
    }),
    commitRegistrySnapshot: vi.fn(async () => {
      order.push('commit_registry_snapshot');
      return {
        releaseId: publicationWorkflowTestReleaseId,
        changed: true,
        recovery: 'committed' as const,
      };
    }),
    publishRegistrySnapshot: vi.fn(async () => {
      order.push('publish_registry_snapshot');
      return {
        releaseId: publicationWorkflowTestReleaseId,
        changed: true,
        recovery: 'committed' as const,
      };
    }),
    classifyFailure: vi.fn(() => publicationWorkflowTestRetryableFailure),
    recordExecutionFailure: vi.fn(async () => {
      order.push('record_execution_failure');
      return { status: 'recorded' as const };
    }),
  } as Mocked<WorkshopRegistryPublicationWorkflowStepService>;

  installWorkshopPublicationWorkflowStepService(service);
  installWorkshopRegistryPublicationWorkflowStepService(registryService);
  return Object.freeze({ service, registryService, order });
}
