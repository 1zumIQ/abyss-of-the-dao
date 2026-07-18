import 'server-only';

import { createDrizzleProfilePersistence } from './drizzle-profile-persistence';
import { createWorkshopIdentityService } from './profile-service';
import { createWorkshopRequestIdentity } from './request-actor';

export const workshopIdentityService = createWorkshopIdentityService(
  createDrizzleProfilePersistence(),
);

export const workshopRequestIdentity = createWorkshopRequestIdentity(
  workshopIdentityService,
);
