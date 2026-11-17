import 'server-only';

import {
  workshopAdministrationNavigationResponseCodec,
  type WorkshopAdministrationNavigationViewV1,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  createDrizzleWorkshopAdministrationNavigationReaders,
  createWorkshopAdministrationNavigationRead,
} from '@daoyuan/workshop-governance/administration/server/navigation';
import { countWaitingReviewSubmissions } from '@daoyuan/review/server/waiting-submissions';
import { countUnresolvedWikiGenerationFailures } from '@daoyuan/wiki-authoring/server/generation-runs';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  listOverdueScriptReviewReportCleanupPackages,
} from '@daoyuan/script-review/server/drizzle-report-cleanup-administration';
import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  hasNoRequestBody,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../_lib/http';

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
    async getNavigation(request: Request): Promise<Response> {
      if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      if (
        request.method !== 'GET'
        || !hasNoRequestBody(request)
        || !hasNoQueryParameters(request)
      ) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      try {
        const view = await dependencies.readNavigation(request, dependencies.environment);
        return workshopBrowserJsonResponse(
          workshopAdministrationNavigationResponseCodec.currentSchema,
          workshopAdministrationNavigationResponseCodec.encode(view),
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error,
          'administration',
          'get_navigation',
          projectWorkshopPublisherAdminHttpError,
          request,
        );
      }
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
      }, {
        countFailedWikiRuns: (transaction, now, limit) => (
          countUnresolvedWikiGenerationFailures(transaction, now, limit)
        ),
      }),
    }),
  });
