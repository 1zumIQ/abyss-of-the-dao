import 'server-only';

import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { workshopAccessFlagProvider } from '#workshop/provider/production-access';
import { createWorkshopAccessPolicy } from '@daoyuan/workshop-governance/access/server';

/** Workshop's access gate over the verified session and the configured access flag. */
export const readWorkshopAccess = createWorkshopAccessPolicy({
  readSession: readVerifiedAuthSession,
  accessProvider: workshopAccessFlagProvider,
});
