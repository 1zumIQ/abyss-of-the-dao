import 'server-only';

import { createDrizzleAuthoringPersistence } from './drizzle-persistence';
import { createWorkshopAuthoringService } from './service';

export { encodeAuthoringDraftForStorage, type EncodedAuthoringDraft } from './draft-storage';
export { createDrizzleAuthoringPersistence } from './drizzle-persistence';
export type {
  CreatePackageDraftRecord,
  PersistenceFailure,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from './persistence';
export { createWorkshopAuthoringService, type WorkshopIdGenerator } from './service';

export const workshopAuthoringService = createWorkshopAuthoringService(
  createDrizzleAuthoringPersistence(),
);
