import 'server-only';

import { cache } from 'react';

import { hasWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain/authorization';
import { hasWorkshopSession } from '@daoyuan/workshop-governance/identity/server/request-actor';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

export const loadAuthoringCreatePermissions = privateWorkshopPageLoader(
  cache(async () => {
    const request = await createPrivateWorkshopPageRequest('/workshop/create');
    const [actor, hasSession] = await Promise.all([
      workshopPageRequestIdentity.readActor(request),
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
