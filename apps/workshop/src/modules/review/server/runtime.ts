import 'server-only';

import { createDraftFromRejectedSubmission } from '@/modules/authoring/server';
import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server';
import {
  createVercelBlobPlatform,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';

import { createWorkshopReviewAssetPreviewPort } from './asset-preview';
import { createDrizzleWorkshopReviewPersistence } from './drizzle-persistence';
import {
  createInitialReleaseReviewBaselinePort,
} from './persistence';
import {
  createWorkshopReviewRequestService,
  type WorkshopReviewRequestService,
} from './request-service';
import { createWorkshopReviewService } from './service';

export function createWorkshopReviewRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopReviewRequestService {
  const blobPlatform = createVercelBlobPlatform(
    resolveWorkshopRuntimeBlobConfig(environment),
  );
  const review = createWorkshopReviewService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopReviewPersistence(),
    baseline: createInitialReleaseReviewBaselinePort(),
    catalog: createPublishedWorkshopValidationCatalogPort(),
    assetPreview: createWorkshopReviewAssetPreviewPort(blobPlatform),
    createRejectedRevisionDraft: createDraftFromRejectedSubmission,
  });
  return createWorkshopReviewRequestService(workshopRequestIdentity, review);
}

let runtime: WorkshopReviewRequestService | undefined;

/** Database, Blob, and catalog adapters are composed only for an enabled request. */
export function getWorkshopReviewRequestService(): WorkshopReviewRequestService {
  runtime ??= createWorkshopReviewRuntime();
  return runtime;
}
