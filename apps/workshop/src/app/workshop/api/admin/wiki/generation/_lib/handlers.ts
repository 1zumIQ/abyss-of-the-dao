import 'server-only';

import type { WikiGenerationRequest, WikiGenerationStart } from '@daoyuan/wiki-authoring/agent/generation';
import { wikiAgentSettingsViewCodec, type WikiAgentSettingsView } from '@daoyuan/wiki-authoring/agent/settings';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import {
  wikiGenerationCommandSchema,
  wikiGenerationResponseSchema,
} from '@daoyuan/workshop-governance/administration/domain';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopBrowserMutationGuardResult } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_ADMIN_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WikiGenerationHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<void>;
  /** The profile of the request's actor, read after access was granted. */
  readActorProfileId: (request: Request, environment: WorkshopEnvironment) => Promise<string | null>;
  start: (request: WikiGenerationRequest) => Promise<WikiGenerationStart>;
  readSettingsView: () => Promise<WikiAgentSettingsView>;
}>;

/**
 * Operator control of Wiki generation: plan or start the runs of a package,
 * and read the WikiSummaryAgent's settings.
 * Operators change the settings in the Cloudflare dashboard; Workshop offers
 * no write route for them.
 */
export function createWikiGenerationHttpHandlers(dependencies: WikiGenerationHandlerDependencies) {
  const { environment } = dependencies;
  return Object.freeze({
    /** Plans, and with `apply` starts, the generation runs of a package. */
    async start(request: Request): Promise<Response> {
      if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      const boundary = dependencies.evaluateMutationRequest(request, environment);
      if (!boundary.ok) {
        return workshopPublisherAdminHttpError(
          boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
        );
      }
      try {
        await dependencies.requireAccess(request, environment);
        const actorProfileId = await dependencies.readActorProfileId(request, environment);
        if (actorProfileId === null) return workshopPublisherAdminHttpError('FORBIDDEN');
        if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
          return workshopPublisherAdminHttpError('INVALID_REQUEST');
        }
        const command = await parseWorkshopJson(request, wikiGenerationCommandSchema);
        if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
        const { rewrite, ...input } = command.value.data;
        const outcome = await dependencies.start({
          ...input,
          ...(rewrite === true ? { review: true } : {}),
          origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
        });
        if (outcome.status === 'not_found') return workshopPublisherAdminHttpError('NOT_FOUND');
        return workshopBrowserJsonResponse(
          wikiGenerationResponseSchema,
          { schemaVersion: 1, data: outcome },
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error, 'administration', 'start_wiki_generation', projectWorkshopPublisherAdminHttpError, request,
        );
      }
    },

    async getAgentSettings(request: Request): Promise<Response> {
      if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
        return workshopPublisherAdminHttpError('NOT_FOUND');
      }
      if (request.method !== 'GET' || request.body !== null || !hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      try {
        await dependencies.requireAccess(request, environment);
        return workshopBrowserJsonResponse(
          wikiAgentSettingsViewCodec.currentSchema,
          wikiAgentSettingsViewCodec.encode(await dependencies.readSettingsView()),
          { headers: WORKSHOP_ADMIN_API_NO_STORE_HEADERS },
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error, 'administration', 'get_wiki_agent_settings', projectWorkshopPublisherAdminHttpError, request,
        );
      }
    },
  });
}
