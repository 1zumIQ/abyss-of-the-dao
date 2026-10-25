import 'server-only';

import {
  createNotificationAdministrationHandlers,
  type NotificationAdministrationDependencies,
} from '@daoyuan/notifications/administration/server';
import { isAuthenticWorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain/contracts';
import { workshopBrowserJsonResponse, WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';
import { reportWorkshopHttpFailure } from '@daoyuan/workshop-observability/failure';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

type WorkshopNotificationAdministrationInput = Pick<
  NotificationAdministrationDependencies,
  'environment' | 'requireAccess' | 'evaluateMutation' | 'parseJson' | 'backend'
>;

/** Notification administration behind the Workshop zone flag, identity, JSON and failure reporting. */
export function createWorkshopNotificationAdministrationHandlers(input: WorkshopNotificationAdministrationInput) {
  return createNotificationAdministrationHandlers({
    ...input,
    isEnabled: (environment) => environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true',
    classifyAccessFailure: (error) => !isAuthenticWorkshopIdentityError(error) ? null
      : error.code === 'AUTHENTICATION_REQUIRED' ? 'UNAUTHENTICATED' : 'FORBIDDEN',
    json: workshopBrowserJsonResponse,
    securityHeaders: WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
    readFailureMetadata: readWorkshopFailurePhase,
    reportFailure: (request, report) => reportWorkshopHttpFailure(
      reportWorkshopFailure,
      report.error,
      'administration',
      report.operation,
      {
        response: report.response,
        status: report.response.status,
        code: report.code,
        ...(report.notificationId === undefined ? {} : { workItemId: report.notificationId }),
        ...(report.outcome === undefined ? {} : { outcome: report.outcome }),
        errorProjection: report.errorProjection,
      },
      request,
    ),
  });
}
