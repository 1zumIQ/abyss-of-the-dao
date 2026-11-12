import 'server-only';

import { withWorkshopDb } from '@/platform/database';
import { createDrizzleReadOnlyProfilePersistence } from '@daoyuan/workshop-governance/identity/server/drizzle-read-only-profile-persistence';
import { createDrizzleWorkshopOperatorReadOnlyActors } from '@daoyuan/workshop-governance/identity/server/operator-profile';
import {
  createWorkshopReadOnlyIdentityService,
  createWorkshopReadOnlyRequestIdentity,
  type WorkshopRequestAdmission,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';

const identity = createWorkshopReadOnlyIdentityService(createDrizzleReadOnlyProfilePersistence(withWorkshopDb));
const operators = createDrizzleWorkshopOperatorReadOnlyActors(withWorkshopDb);

export function bindWorkshopReadOnlyRequestIdentity(admit?: WorkshopRequestAdmission) {
  return createWorkshopReadOnlyRequestIdentity(identity, operators, admit);
}
