import 'server-only';

import { cache } from 'react';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV1,
} from '@daoyuan/editor/authoring/domain/dashboard';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';
import { readAuthoringDashboard } from '@daoyuan/editor/authoring/server/dashboard-query';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { readWorkshopSessionKey } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { parseWorkshopBrowserJsonForRsc } from '@daoyuan/workshop-client/server/browser-json';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest } from './private-page-request';

export const loadAuthoringDashboardInitialState = privateWorkshopPageLoader(
  cache(async (): Promise<AuthoringDashboardInitialState> => {
    const request = await createPrivateWorkshopPageRequest('/workshop/dashboard');
    const [outcome, sessionKey] = await Promise.all([
      workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringDashboard(transaction, actor),
      ),
      readWorkshopSessionKey(request),
    ]);
    if (sessionKey === null) {
      return { kind: 'unauthenticated', sessionKey: null };
    }
    return {
      kind: 'ready',
      sessionKey,
      dashboard: outcome
        ? parseWorkshopBrowserJsonForRsc(
            workshopAuthoringDashboardSchemaV1,
            outcome.result,
          )
        : createUnprovisionedAuthoringDashboard(),
    };
  }),
);
