import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  getWorkshopPublicationPlanSelection,
  resolveWorkshopPublicationRuntimeComponents,
} from '@/modules/publication/server/runtime-configuration';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import { createRuntimeWorkshopWorkflowDispatchService } from '@/platform/workflow-dispatch';
import { workshopWorkflowDispatchProvider } from '#workshop/provider/workflow-dispatch-provider';
import {
  activeWorkshopValidationRuleset,
} from '@/modules/validation/server/active-ruleset';
import {
  createPublishedWorkshopValidationCatalogPort,
} from '@/modules/validation/server/published-catalog';
import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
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
  const workflowDispatch = createRuntimeWorkshopWorkflowDispatchService(
    workshopWorkflowDispatchProvider,
    environment,
  );
  const blobPlatform = createWorkshopBlobPlatform(
    resolveWorkshopBlobProviderConfig(environment),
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
    currentRulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
  });
  return createWorkshopReviewRequestService(requestIdentity, review, {
    async dispatchRegisteredAttempt(releasePublicationId) {
      return workflowDispatch.dispatch({ kind: 'publication', releasePublicationId });
    },
  });
}
