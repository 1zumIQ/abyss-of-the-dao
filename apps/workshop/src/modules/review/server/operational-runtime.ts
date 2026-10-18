import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  activeWorkshopValidationRuleset,
} from '@/modules/validation/server/active-ruleset';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server/published-catalog';
import {
  createVercelBlobPlatform,
} from '@/platform/blob/server/vercel-blob-adapter';
import {
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server/runtime-config';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createWorkshopReviewAssetPreviewPort } from './asset-preview';
import { createDrizzleWorkshopReviewPersistence } from './drizzle-persistence';
import { createDrizzleWorkshopReviewBaselinePort } from './release-baseline';
import {
  createWorkshopReviewRequestService,
  type WorkshopReviewRequestService,
} from './request-service';
import {
  createWorkshopReviewService,
  type CreateRejectedRevisionDraftPort,
  type WorkshopReviewService,
} from './service';

function decisionRuntimeRequired(): never {
  throw new Error('Workshop review decisions require the publication runtime');
}

/**
 * Composes queue, detail, claim, revision, and asset-preview operations without
 * loading image publication or Workflow code into those route functions.
 * Decision methods fail closed if this runtime is ever wired to a decision
 * route by mistake.
 */
export function createWorkshopReviewOperationalRuntime(
  createRejectedRevisionDraft:
    CreateRejectedRevisionDraftPort<WorkshopDatabaseTransaction>,
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopReviewRequestService {
  const blobPlatform = createVercelBlobPlatform(
    resolveWorkshopRuntimeBlobConfig(environment),
  );
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  const service = createWorkshopReviewService<WorkshopDatabaseTransaction>({
    persistence: createDrizzleWorkshopReviewPersistence(),
    baseline: createDrizzleWorkshopReviewBaselinePort(),
    catalog: createPublishedWorkshopValidationCatalogPort(
      trustedPackages.loadTrustedPackages,
    ),
    assetPreview: createWorkshopReviewAssetPreviewPort(blobPlatform),
    createRejectedRevisionDraft,
    approvalPublicationPlan: Object.freeze({
      createPlan: decisionRuntimeRequired,
    }),
    currentRuleset: activeWorkshopValidationRuleset.descriptor,
  });
  const operationalService: WorkshopReviewService<WorkshopDatabaseTransaction> =
    Object.freeze({
      ...service,
      decide: decisionRuntimeRequired,
      approveSubmission: decisionRuntimeRequired,
      rejectSubmission: decisionRuntimeRequired,
  });
  return createWorkshopReviewRequestService(
    requestIdentity,
    operationalService,
    Object.freeze({
      dispatchRegisteredAttempt: async () => decisionRuntimeRequired(),
    }),
  );
}
