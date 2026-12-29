import 'server-only';

import { cache } from 'react';

import {
  createUnprovisionedAuthoringDashboardPage,
  DEFAULT_AUTHORING_DASHBOARD_QUERY,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';
import { readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { readWorkshopSessionKey } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { dashboardCardUnreadableReporter } from './degraded-authoring-read';
import { privateWorkshopPageLoader } from './private-page-loader';
import { createPrivateWorkshopPageRequest, workshopPageRequestIdentity } from './private-page-request';

export const loadAuthoringDashboardInitialState = privateWorkshopPageLoader(
  cache((): Promise<AuthoringDashboardInitialState> => runPromise(Effect.gen(function* () {
    const request = yield* portStep(() => createPrivateWorkshopPageRequest());
    // Both lookups share the same verified cookie on this Request.
    const [outcome, sessionKey] = yield* Effect.all([portStep(() => workshopPageRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringDashboardPage(
          transaction,
          actor,
          DEFAULT_AUTHORING_DASHBOARD_QUERY,
          { reportUnreadableCard: dashboardCardUnreadableReporter(
            new Request(new URL('/workshop/dashboard', request.url), request), 'render',
          ) },
        ),
      )), portStep(() => readWorkshopSessionKey(request))], { concurrency: 'unbounded' });
    if (sessionKey === null) {
      return { kind: 'unauthenticated', sessionKey: null };
    }
    return {
      kind: 'ready',
      sessionKey,
      // The query validated its page; the page component bounds these props.
      dashboard: outcome ? outcome.result : createUnprovisionedAuthoringDashboardPage(),
    };
  }))),
);
