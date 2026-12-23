import 'server-only';

import {
  createUnprovisionedAuthoringDashboardPage,
  workshopAuthoringDashboardQuerySchemaV1,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import { readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { dashboardCardUnreadableReporter } from '@/app/workshop/_lib/degraded-authoring-read';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { hasWorkshopSession } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopAuthoringHttpError } from './http';
import {
  preflightAuthoringRead,
  respondAuthoringRead,
  workshopAuthoringReadResponse,
} from './read-http';

function readDashboardQuery(request: Request): WorkshopAuthoringDashboardQueryV1 | null {
  const raw = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = workshopAuthoringDashboardQuerySchemaV1.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function getWorkshopAuthoringDashboardPage(request: Request): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const rejected = preflightAuthoringRead(request, process.env, true);
    if (rejected) return rejected;
    const query = readDashboardQuery(request);
    if (!query) return workshopAuthoringHttpError('INVALID_REQUEST');

    return yield* portStep(() => respondAuthoringRead('get_dashboard_page', request, () => runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => workshopReadOnlyRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => readAuthoringDashboardPage(transaction, actor, query, {
          reportUnreadableCard: dashboardCardUnreadableReporter(request, 'route'),
        }),
        process.env,
      ));
      if (!outcome) {
        if (!(yield* portStep(() => hasWorkshopSession(request, process.env)))) {
          return workshopAuthoringHttpError('AUTHENTICATION_REQUIRED');
        }
        if (query.ownership === 'others') {
          return workshopAuthoringHttpError('FORBIDDEN');
        }
        return workshopAuthoringReadResponse('Dashboard page', createUnprovisionedAuthoringDashboardPage(query));
      }
      return workshopAuthoringReadResponse('Dashboard page', outcome.result);
    }))));
  }));
}
