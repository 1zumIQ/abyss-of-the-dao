import 'server-only';

import { createDraftFromRejectedSubmission } from '@/modules/authoring/server';
import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  createWorkshopPublicationRuntime,
  getWorkshopPublicationRuntime,
  type WorkshopPublicationRuntime,
} from '@/modules/publication/server';
import { createDrizzleWorkshopTrustedPackageCatalogReadPort } from '@/modules/resolution/server';
import {
  createVercelWorkshopPublicationWorkflowDispatcher,
} from '@/modules/publication/workflow';
import {
  activeWorkshopValidationRuleset,
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server';
import {
  createVercelBlobPlatform,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';

import { createWorkshopReviewAssetPreviewPort } from './asset-preview';
import { createWorkshopApprovalPublicationPlanFactory } from './approval-publication';
import { createDrizzleWorkshopReviewPersistence } from './drizzle-persistence';
import { createDrizzleWorkshopReviewBaselinePort } from './release-baseline';
import {
  createWorkshopReviewRequestService,
  type WorkshopReviewRequestService,
} from './request-service';
import { createWorkshopReviewService } from './service';

export function createWorkshopReviewRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopReviewRequestService {
  let injectedPublicationRuntime: WorkshopPublicationRuntime | undefined;
  const publicationRuntime = environment === process.env
    ? getWorkshopPublicationRuntime
    : () => {
        injectedPublicationRuntime ??= createWorkshopPublicationRuntime(environment);
        return injectedPublicationRuntime;
      };
  const blobPlatform = createVercelBlobPlatform(
    resolveWorkshopRuntimeBlobConfig(environment),
  );
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  const review = createWorkshopReviewService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopReviewPersistence(),
    baseline: createDrizzleWorkshopReviewBaselinePort(),
    catalog: createPublishedWorkshopValidationCatalogPort(
      trustedPackages.loadTrustedPackages,
    ),
    assetPreview: createWorkshopReviewAssetPreviewPort(blobPlatform),
    createRejectedRevisionDraft: createDraftFromRejectedSubmission,
    approvalPublicationPlan: Object.freeze({
      createPlan(input) {
        return createWorkshopApprovalPublicationPlanFactory(
          publicationRuntime().planSelection,
        ).createPlan(input);
      },
    }),
    currentRuleset: activeWorkshopValidationRuleset.descriptor,
  });
  return createWorkshopReviewRequestService(workshopRequestIdentity, review, {
    dispatchRegisteredAttempt(releasePublicationId) {
      const runtime = publicationRuntime();
      return createVercelWorkshopPublicationWorkflowDispatcher(
        runtime.dispatchService,
      ).dispatchRegisteredAttempt(releasePublicationId);
    },
  });
}

let runtime: WorkshopReviewRequestService | undefined;

/** Database, Blob, and catalog adapters are composed only for an enabled request. */
export function getWorkshopReviewRequestService(): WorkshopReviewRequestService {
  runtime ??= createWorkshopReviewRuntime();
  return runtime;
}
