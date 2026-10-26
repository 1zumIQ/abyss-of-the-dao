import 'server-only';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringDashboardSchemaV1,
} from '@daoyuan/editor/authoring/domain/dashboard';
import { readAuthoringDashboard } from '@daoyuan/editor/authoring/server/dashboard-query';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { hasWorkshopSession } from '@daoyuan/workshop-governance/identity/server/request-actor';

import {
  workshopAuthoringDashboardResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
} from './read-http';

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
    const parsed = workshopAuthoringDashboardSchemaV1.safeParse(outcome.result);
    return parsed.success
      ? workshopAuthoringDashboardResponse(parsed.data)
      : workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_dashboard', request);
  }
}
