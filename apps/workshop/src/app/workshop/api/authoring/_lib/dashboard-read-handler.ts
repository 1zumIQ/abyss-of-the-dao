import 'server-only';

import { createUnprovisionedAuthoringDashboard } from '@daoyuan/editor/authoring/domain/dashboard';
import {
  createUnprovisionedAuthoringDashboardPage,
  workshopAuthoringDashboardPageSchemaV1,
  workshopAuthoringDashboardQuerySchemaV1,
  type WorkshopAuthoringDashboardQueryV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';
import { readAuthoringDashboard, readAuthoringDashboardPage } from '@daoyuan/editor/authoring/server/dashboard-query';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { hasWorkshopSession } from '@daoyuan/workshop-governance/identity/server/request-actor';

import {
  workshopAuthoringDashboardResponse,
  workshopAuthoringDataResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
} from './read-http';

function readDashboardQuery(request: Request): WorkshopAuthoringDashboardQueryV1 | null {
  const raw = Object.fromEntries(new URL(request.url).searchParams);
  const parsed = workshopAuthoringDashboardQuerySchemaV1.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export async function getWorkshopAuthoringDashboard(request: Request): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringDashboard(transaction, actor),
      process.env,
    );
    if (!outcome) {
      if (await hasWorkshopSession(request, process.env)) {
        return workshopAuthoringDashboardResponse(
          createUnprovisionedAuthoringDashboard(),
        );
      }
      return workshopAuthoringHttpError('AUTHENTICATION_REQUIRED', 401);
    }
    return workshopAuthoringDashboardResponse(outcome.result);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_dashboard', request);
  }
}

export async function getWorkshopAuthoringDashboardPage(request: Request): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env, true);
  if (rejected) return rejected;
  const query = readDashboardQuery(request);
  if (!query) return workshopAuthoringHttpError('INVALID_REQUEST', 400);

  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringDashboardPage(transaction, actor, query),
      process.env,
    );
    if (!outcome) {
      if (!(await hasWorkshopSession(request, process.env))) {
        return workshopAuthoringHttpError('AUTHENTICATION_REQUIRED', 401);
      }
      if (query.ownership === 'others') {
        return workshopAuthoringHttpError('FORBIDDEN', 403);
      }
      return workshopAuthoringDataResponse(
        workshopAuthoringDashboardPageSchemaV1,
        createUnprovisionedAuthoringDashboardPage(query),
      );
    }
    return workshopAuthoringDataResponse(
      workshopAuthoringDashboardPageSchemaV1,
      outcome.result,
    );
  } catch (error) {
    return reportAuthoringReadError(error, 'get_dashboard_page', request);
  }
}
