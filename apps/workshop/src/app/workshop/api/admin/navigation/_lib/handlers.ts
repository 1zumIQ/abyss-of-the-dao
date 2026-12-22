import 'server-only';

import {
  workshopAdministrationNavigationResponseCodec,
  type WorkshopAdministrationNavigationViewV1,
} from '@daoyuan/workshop-administration/domain';
import {
  createDrizzleWorkshopAdministrationNavigationReaders,
  createWorkshopAdministrationNavigationRead,
} from '@daoyuan/workshop-administration/server/navigation';
import { privateObjectHeldByReadyUpload } from '@daoyuan/assets/server/private-image-gc-transition';
import { countWaitingReviewSubmissions } from '@daoyuan/review/server/waiting-submissions';
import { countUnresolvedWikiGenerationFailures } from '@daoyuan/wiki-authoring/server/generation-runs';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  listOverdueScriptReviewReportCleanupPackages,
} from '@daoyuan/script-review/server/drizzle-report-cleanup-administration';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopAdministrationNavigationHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  readNavigation: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<WorkshopAdministrationNavigationViewV1>;
}>;

/** GET of the management rail's destinations and queue counts for the signed-in viewer. */
export function createWorkshopAdministrationNavigationHttpHandlers(
  dependencies: WorkshopAdministrationNavigationHandlerDependencies,
) {
  return Object.freeze({
    getNavigation(request: Request): Promise<Response> {
      return runPromise(Effect.gen(function* () {
        if (!isWorkshopZoneEnabled(dependencies.environment)) {
          return workshopPublisherAdminHttpError('NOT_FOUND');
        }
        if (
          request.method !== 'GET'
          || !hasNoRequestBody(request)
          || !hasNoQueryParameters(request)
        ) {
          return workshopPublisherAdminHttpError('INVALID_REQUEST');
        }
        return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
          const view = yield* portStep(() => dependencies.readNavigation(request, dependencies.environment));
          return workshopValidatedBrowserJsonResponse(
            workshopAdministrationNavigationResponseCodec.encode(view),
            { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
          );
        }), {
          request,
          subsystem: 'administration',
          operation: 'get_navigation',
          project: projectWorkshopPublisherAdminHttpError,
        }));
      }));
    },
  });
}

export const workshopAdministrationNavigationHttpHandlers =
  createWorkshopAdministrationNavigationHttpHandlers({
    environment: process.env,
    readNavigation: createWorkshopAdministrationNavigationRead({
      identity: createWorkshopRegistryBackedRequestIdentity(),
      readers: createDrizzleWorkshopAdministrationNavigationReaders({
        countPendingReviews: countWaitingReviewSubmissions,
      }, {
        listOverdueScriptReviewReportCleanupPackages,
        privateObjectHeldByReadyUpload,
      }, {
        countFailedWikiRuns: (transaction, now, limit) => (
          countUnresolvedWikiGenerationFailures(transaction, now, limit)
        ),
      }),
    }),
  });
