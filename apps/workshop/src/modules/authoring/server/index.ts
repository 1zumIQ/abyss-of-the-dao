import 'server-only';

import { workshopRequestIdentity } from '@/modules/identity/server';

import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
import { createWorkshopAuthoringRequestService } from './request-service';
import { createWorkshopAuthoringService } from './service';

export {
  decodeAuthoringDraftFromStorage,
  encodeAuthoringDraftForStorage,
  type DecodedAuthoringDraft,
  type EncodedAuthoringDraft,
} from './draft-storage';
export { createDrizzleAuthoringPersistence } from './drizzle-persistence';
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

const workshopAuthoringService = createWorkshopAuthoringService(
  createDrizzleAuthoringPersistence(),
);

export const workshopAuthoringRequestService = createWorkshopAuthoringRequestService(
  workshopRequestIdentity,
  workshopAuthoringService,
);
