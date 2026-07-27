import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  getWorkshopPublicationPlanSelection,
  resolveWorkshopPublicationRuntimeComponents,
} from '@/modules/publication/server/runtime-configuration';
import {
  createWorkshopPublicationRequestDispatchService,
  getWorkshopPublicationRequestDispatchService,
} from '@/modules/publication/server/request-orchestration-runtime';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import {
  createVercelWorkshopPublicationWorkflowDispatcher,
} from '@/modules/publication/workflow';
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
import { createWorkshopApprovalPublicationPlanFactory } from './approval-publication';
import { createDrizzleWorkshopReviewPersistence } from './drizzle-persistence';
import { createDrizzleWorkshopReviewBaselinePort } from './release-baseline';
import {
  createWorkshopReviewRequestService,
  type WorkshopReviewRequestService,
} from './request-service';
import {
  createWorkshopReviewService,
  type CreateRejectedRevisionDraftPort,
} from './service';

export function createWorkshopReviewRuntime(
  createRejectedRevisionDraft:
    CreateRejectedRevisionDraftPort<WorkshopDatabaseTransaction>,
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopReviewRequestService {
  const planSelection = environment === process.env
    ? getWorkshopPublicationPlanSelection()
    : resolveWorkshopPublicationRuntimeComponents(environment).planSelection;
  const dispatchService = environment === process.env
    ? getWorkshopPublicationRequestDispatchService()
    : createWorkshopPublicationRequestDispatchService(environment);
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
    createRejectedRevisionDraft,
    approvalPublicationPlan: Object.freeze({
      createPlan(input) {
        return createWorkshopApprovalPublicationPlanFactory(
          planSelection,
        ).createPlan(input);
      },
    }),
    currentRuleset: activeWorkshopValidationRuleset.descriptor,
  });
  return createWorkshopReviewRequestService(requestIdentity, review, {
    dispatchRegisteredAttempt(releasePublicationId) {
      return createVercelWorkshopPublicationWorkflowDispatcher(
        dispatchService,
      ).dispatchRegisteredAttempt(releasePublicationId);
    },
  });
}
