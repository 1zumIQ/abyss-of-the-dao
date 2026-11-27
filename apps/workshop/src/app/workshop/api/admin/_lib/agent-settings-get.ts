import 'server-only';

import type { AgentSettingsView } from '@daoyuan/agent-runtime/settings';
import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { hasNoQueryParameters, WORKSHOP_ADMIN_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';

import { projectWorkshopPublisherAdminHttpError, workshopPublisherAdminHttpError } from './http';

export function createAgentSettingsGet(options: Readonly<{
  requireAccess: (request: Request, identity: typeof workshopReadOnlyRequestIdentity) => Promise<unknown>;
  readView: () => Promise<AgentSettingsView>;
  encode: (view: AgentSettingsView) => SchemaEnvelope<number, AgentSettingsView>;
  operation: string;
}>) {
  return async function GET(request: Request): Promise<Response> {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopPublisherAdminHttpError('NOT_FOUND');
    }
    if (request.method !== 'GET' || request.body !== null || !hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    try {
      await options.requireAccess(request, workshopReadOnlyRequestIdentity);
      const view = options.encode(await options.readView());
      return workshopValidatedBrowserJsonResponse(view, { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error, 'administration', options.operation, projectWorkshopPublisherAdminHttpError, request,
      );
    }
  };
}
