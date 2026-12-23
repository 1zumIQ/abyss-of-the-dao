import 'server-only';

import {
  createNotificationAdministrationHandlers,
  type NotificationAdministrationDependencies,
} from '@daoyuan/notifications/administration/server';
import { isAuthenticWorkshopIdentityError, WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import { workshopBrowserJsonResponse, WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';
import { reportWorkshopHttpFailure } from '@daoyuan/workshop-observability/failure';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { rejectHiddenWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type WorkshopNotificationAdministrationInput = Pick<
  NotificationAdministrationDependencies,
  'environment' | 'requireAccess' | 'parseJson' | 'readSender' | 'people' | 'backend'
>;

type WorkshopActorReader = Readonly<{
  readActor(request: Request, environment: Readonly<Record<string, string | undefined>>): Promise<Readonly<{ publisherId: string }> | null>;
}>;
type PublisherProfileReader = Readonly<{
  byPublisherId(publisherId: string): Promise<Readonly<{ displayName: string; username: string }> | null>;
}>;

/**
 * The signed-in administrator as a notification sender, keyed by publisher ID so a rename keeps
 * one sender. Access is already confirmed, so a missing actor is a denial.
 */
export function createWorkshopNotificationSenderReader(
  identity: WorkshopActorReader,
  profiles: PublisherProfileReader,
): NotificationAdministrationDependencies['readSender'] {
  return (request, environment) => runPromise(Effect.gen(function* () {
    const actor = yield* portStep(() => identity.readActor(request, environment));
    if (!actor) return yield* Effect.fail(new WorkshopIdentityError('FORBIDDEN', 'Notification administration permission is required'));
    const profile = yield* portStep(() => profiles.byPublisherId(actor.publisherId));
    return {
      key: `administrator:${actor.publisherId}`,
      kind: 'administrator',
      name: profile?.displayName ?? actor.publisherId,
      username: profile?.username ?? null,
    };
  }));
}

/** Notification administration behind the Workshop zone flag, identity, JSON and failure reporting. */
export function createWorkshopNotificationAdministrationHandlers(input: WorkshopNotificationAdministrationInput) {
  return createNotificationAdministrationHandlers({
    ...input,
    rejectMutation: (request, environment, operation, errorResponse) => rejectHiddenWorkshopBrowserMutation(
      request, environment, 'administration', operation,
      (code) => errorResponse(code === 'SERVICE_UNAVAILABLE' ? 'UNAVAILABLE' : code),
    ),
    isEnabled: isWorkshopZoneEnabled,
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
