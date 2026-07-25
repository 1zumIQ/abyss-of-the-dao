import 'server-only';

import { workshopRequestIdentity } from '@/modules/identity/server';
import { createDrizzleWorkshopContentDiffBaselinePort } from '@/modules/content-diff/server';
import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
  createPublishedWorkshopTrustedCatalogLoader,
} from '@/modules/resolution/server';

import { createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence } from './drizzle-current-draft-source';
import { createDrizzleWorkshopAuthoringDraftDiffPersistence } from './drizzle-draft-diff';
import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
import { createDrizzleWorkshopAuthoringReadModel } from './drizzle-read-model';
import { createWorkshopAuthoringReadModelRequestService } from './read-model-request-service';
import { createWorkshopAuthoringRequestService } from './request-service';
import { createWorkshopAuthoringService } from './service';
import { createRuntimeWorkshopAuthoringRelationCatalog } from './registry-relation-catalog';
import {
  createWorkshopAuthoringDraftDiffRequestService,
  createWorkshopAuthoringDraftDiffService,
} from './draft-diff';
import {
  createWorkshopDraftResolutionPreviewRequestService,
  createWorkshopDraftResolutionPreviewService,
} from './draft-resolution-preview';

export { createDrizzleAuthoringPersistence } from './drizzle-persistence';
export {
  createWorkshopAuthoringDraftDiffRequestService,
  createWorkshopAuthoringDraftDiffService,
  projectAuthoringDraftForReviewDiff,
  WorkshopAuthoringDraftDiffError,
  type WorkshopAuthoringDraftDiffErrorCode,
  type WorkshopAuthoringDraftDiffPersistence,
  type WorkshopAuthoringDraftDiffRequestService,
  type WorkshopAuthoringDraftDiffService,
  type WorkshopAuthoringDraftDiffSource,
} from './draft-diff';
export {
  createDrizzleWorkshopAuthoringDraftDiffPersistence,
} from './drizzle-draft-diff';
export {
  canReadWorkshopAuthoringCurrentDraft,
  WorkshopAuthoringCurrentDraftSourceIntegrityError,
  type WorkshopAuthoringCurrentDraftSource,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';
export {
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence,
} from './drizzle-current-draft-source';
export {
  createWorkshopDraftResolutionPreviewRequestService,
  createWorkshopDraftResolutionPreviewService,
  projectAuthoringDraftResolutionCandidate,
  WorkshopDraftResolutionPreviewError,
  type WorkshopDraftResolutionPreviewRequestService,
  type WorkshopDraftResolutionPreviewService,
  type WorkshopTrustedCatalogLoader,
} from './draft-resolution-preview';
export {
  applyDraftUpdate,
  lockEditableDraft,
  type DraftAfterWriteContext,
  type DraftProposalContext,
  type DraftProposalFactory,
  type DraftProposalReadTransaction,
  type DraftUpdateProposal,
  type EditableDraftLockRequest,
  type LockedEditableDraft,
} from './drizzle-draft-write';
export type {
  AuthoringDraftIdentityDelta,
  AuthoringDraftMutation,
  CreateNextVersionDraftRecord,
  CreatePackageDraftRecord,
  DeleteUnpublishedPackageRecord,
  GetAuthoringDraftRecord,
  ListAuthoringPackagesRecord,
  MutateAuthoringDraftRecord,
  MutateDraftAssetRecord,
  MutatedAuthoringDraft,
  PersistenceFailure,
  PersistenceResult,
  PersistenceSuccess,
  PreparedDraftAssetReferenceRewrite,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from './persistence';
export {
  createWorkshopAuthoringRequestService,
  type WorkshopAuthoringRequestService,
} from './request-service';
export {
  createWorkshopAuthoringService,
  type WorkshopAuthoringRelationCatalog,
  type WorkshopClock,
  type WorkshopAuthoringService,
  type WorkshopIdGenerator,
} from './service';
export {
  createDraftFromRejectedSubmission,
  type CreatedRejectedRevisionDraft,
  type CreateDraftFromRejectedSubmission,
  type CreateDraftFromRejectedSubmissionRecord,
  type CreateDraftFromRejectedSubmissionResult,
  type RejectedRevisionFailureCode,
} from './rejected-revision';
export {
  WorkshopAuthoringReadModelError,
  type WorkshopAuthoringEditorPageBundle,
  type WorkshopAuthoringEntryAddress,
  type WorkshopAuthoringReadModel,
  type WorkshopAuthoringReadModelErrorCode,
  type WorkshopAuthoringStyleAddress,
  type WorkshopAuthoringValidationFindingsAddress,
} from './read-model';
export { createDrizzleWorkshopAuthoringReadModel } from './drizzle-read-model';
export {
  createWorkshopAuthoringReadModelRequestService,
  type WorkshopAuthoringReadModelRequestService,
} from './read-model-request-service';
export {
  createRuntimeWorkshopAuthoringRelationCatalog,
  createWorkshopAuthoringRegistryRelationCatalog,
} from './registry-relation-catalog';

const workshopAuthoringService = createWorkshopAuthoringService(
  createDrizzleAuthoringPersistence(),
  undefined,
  undefined,
  undefined,
  createRuntimeWorkshopAuthoringRelationCatalog(),
);

export const workshopAuthoringRequestService = createWorkshopAuthoringRequestService(
  workshopRequestIdentity,
  workshopAuthoringService,
);

export const workshopAuthoringReadModel = createDrizzleWorkshopAuthoringReadModel();

export const workshopAuthoringReadModelRequestService =
  createWorkshopAuthoringReadModelRequestService(
    workshopRequestIdentity,
    workshopAuthoringReadModel,
  );

const workshopAuthoringDraftDiffService = createWorkshopAuthoringDraftDiffService({
  persistence: createDrizzleWorkshopAuthoringDraftDiffPersistence(),
  baseline: createDrizzleWorkshopContentDiffBaselinePort(),
});

export const workshopAuthoringDraftDiffRequestService =
  createWorkshopAuthoringDraftDiffRequestService(
    workshopRequestIdentity,
    workshopAuthoringDraftDiffService,
  );

const workshopDraftResolutionPreviewService = createWorkshopDraftResolutionPreviewService(
  createDrizzleWorkshopAuthoringCurrentDraftSourcePersistence(),
  createPublishedWorkshopTrustedCatalogLoader(
    createDrizzleWorkshopTrustedPackageCatalogReadPort(),
  ),
);

export const workshopDraftResolutionPreviewRequestService =
  createWorkshopDraftResolutionPreviewRequestService(
    workshopRequestIdentity,
    workshopDraftResolutionPreviewService,
  );
