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
export type {
  CreatePackageDraftRecord,
  DeleteUnpublishedPackageRecord,
  GetAuthoringDraftRecord,
  ListAuthoringPackagesRecord,
  PersistenceFailure,
  PersistenceResult,
  PersistenceSuccess,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from './persistence';
export {
  createWorkshopAuthoringRequestService,
  type WorkshopAuthoringRequestService,
} from './request-service';
export {
  createWorkshopAuthoringService,
  type WorkshopAuthoringService,
  type WorkshopIdGenerator,
} from './service';

const workshopAuthoringService = createWorkshopAuthoringService(
  createDrizzleAuthoringPersistence(),
);

export const workshopAuthoringRequestService = createWorkshopAuthoringRequestService(
  workshopRequestIdentity,
  workshopAuthoringService,
);
