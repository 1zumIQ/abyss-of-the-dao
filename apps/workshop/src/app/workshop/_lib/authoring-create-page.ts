import 'server-only';

import { cache } from 'react';

import { hasWorkshopCapability } from '@/modules/identity/domain/authorization';
import { workshopReadOnlyRequestIdentity } from '@/modules/identity/server/read-only-request-identity';
import { hasWorkshopSession } from '@/modules/identity/server/request-actor';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest } from './private-page-request';

export const loadAuthoringCreatePermissions = privateWorkshopPageLoader(
  cache(async () => {
    const request = await createPrivateWorkshopPageRequest('/workshop/create');
    const [actor, hasSession] = await Promise.all([
      workshopReadOnlyRequestIdentity.readActor(request),
      hasWorkshopSession(request),
    ]);
    return {
      canCreateMod: actor
        ? hasWorkshopCapability(actor, 'create_mod')
        : hasSession,
      canCreateDlc: actor
        ? hasWorkshopCapability(actor, 'manage_dlc')
        : false,
    };
  }),
);
