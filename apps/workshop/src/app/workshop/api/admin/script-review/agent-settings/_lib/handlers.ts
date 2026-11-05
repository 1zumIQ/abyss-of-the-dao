import 'server-only';

import {
  scriptReviewAgentSettingsViewCodec,
  type ScriptReviewAgentSettingsViewV2,
} from '@daoyuan/script-review/domain/agent-settings';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

type WorkshopScriptReviewAdminHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<void>;
  readView: () => Promise<ScriptReviewAgentSettingsViewV2>;
}>;

/**
 * Read-only administration of the Script Review Agent settings. Operators
 * change them in the Cloudflare dashboard; Workshop offers no write route.
 */
export function createWorkshopScriptReviewAdminHttpHandlers(
  dependencies: WorkshopScriptReviewAdminHandlerDependencies,
) {
  return Object.freeze({
    async getAgentSettings(request: Request): Promise<Response> {
      if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      if (request.method !== 'GET' || request.body !== null || new URL(request.url).search !== '') {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      try {
        await dependencies.requireAccess(request, dependencies.environment);
        return workshopBrowserJsonResponse(
          scriptReviewAgentSettingsViewCodec.currentSchema,
          scriptReviewAgentSettingsViewCodec.encode(await dependencies.readView()),
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error,
          'administration',
          'get_script_review_agent_settings',
          projectWorkshopPublisherAdminHttpError,
          request,
        );
      }
    },
  });
}
