import 'server-only';

import { wikiGenerationCommandSchema } from '@daoyuan/workshop-administration/domain';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import type { WorkshopBrowserMutationGuardResult } from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';

import {
  projectWorkshopPublisherAdminHttpError,
  workshopPublisherAdminHttpError,
} from '../../../_lib/http';
import { wikiGenerationCommandResponse, type GenerationCommands } from '../../_lib/generation-command';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export type WikiGenerationHandlerDependencies = GenerationCommands & Readonly<{
  environment: WorkshopEnvironment;
  evaluateMutationRequest: (request: Request, environment: WorkshopEnvironment) => WorkshopBrowserMutationGuardResult;
  requireAccess: (request: Request, environment: WorkshopEnvironment) => Promise<void>;
  /** The profile of the request's actor, read after access was granted. */
  readActorProfileId: (request: Request, environment: WorkshopEnvironment) => Promise<string | null>;
}>;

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
        return await wikiGenerationCommandResponse(
          request, dependencies,
          input.apply ? { actorProfileId, command: 'generate', input: command.value.data } : null,
          async () => ({
            ...input,
            ...(rewrite === true ? { review: true } : {}),
            origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
          }),
        );
      } catch (error) {
        return mapAndReportWorkshopHttpFailure(
          error, 'administration', 'start_wiki_generation', projectWorkshopPublisherAdminHttpError, request,
        );
      }
    },
  });
}
