import 'server-only';

import { cache } from 'react';

import {
  createUnprovisionedAuthoringDashboardPage,
  DEFAULT_AUTHORING_DASHBOARD_QUERY,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';
import { readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { readWorkshopSessionKey } from '@daoyuan/workshop-governance/identity/server/read-only-identity';

import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

export const loadAuthoringDashboardInitialState = privateWorkshopPageLoader(
  cache(async (): Promise<AuthoringDashboardInitialState> => {
    const request = await createPrivateWorkshopPageRequest('/workshop/dashboard');
    // Both lookups share the same verified cookie on this Request.
    const [outcome, sessionKey] = await Promise.all([
      workshopPageRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringDashboardPage(
          transaction,
          actor,
          DEFAULT_AUTHORING_DASHBOARD_QUERY,
        ),
      ),
      readWorkshopSessionKey(request),
    ]);
    if (sessionKey === null) {
      return { kind: 'unauthenticated', sessionKey: null };
    }
    return {
      kind: 'ready',
      sessionKey,
      // The query validated its page; the page component bounds these props.
      dashboard: outcome ? outcome.result : createUnprovisionedAuthoringDashboardPage(),
    };
  }),
);
