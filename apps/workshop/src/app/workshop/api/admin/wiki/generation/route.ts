import { wikiGenerationCommandSchema } from '@daoyuan/workshop-administration/domain';
import { requireWikiContentAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { runWorkshopWikiGenerationOperation, startWorkshopWikiGeneration } from '#workshop/provider/wiki-generation';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { hasNoQueryParameters, parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { projectWorkshopPublisherAdminHttpError, workshopPublisherAdminHttpError } from '../../_lib/http';
import { wikiGenerationCommandResponse } from '../_lib/generation-command';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const commands = {
  startGeneration: startWorkshopWikiGeneration,
  runGenerationOperation: runWorkshopWikiGenerationOperation,
};

export function POST(request: Request): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const environment = process.env;
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopPublisherAdminHttpError('NOT_FOUND');
    }
    const boundary = evaluateWorkshopBrowserMutation(request, environment);
    if (!boundary.ok) {
      return workshopPublisherAdminHttpError(
        boundary.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'NOT_FOUND',
      );
    }
    return yield* portStep(() => respondWorkshopRoute('administration', Effect.gen(function* () {
      const actorProfileId = yield* portStep(() => requireWikiContentAdministrationAccess(request, requestIdentity, environment));
      if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
        return workshopPublisherAdminHttpError('INVALID_REQUEST');
      }
      const command = yield* parseWorkshopJson(request, wikiGenerationCommandSchema);
      if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
      const { rewrite, ...input } = command.value.data;
      return yield* portStep(() => wikiGenerationCommandResponse(
        request, commands,
        input.apply ? { actorProfileId, command: 'generate', input: command.value.data } : null,
        () => runPromise(Effect.gen(function* () {
    return ({
          ...input,
          ...(rewrite === true ? { review: true } : {}),
          origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
        });
  })),
      ));
    }), {
      request,
      subsystem: 'administration',
      operation: 'start_wiki_generation',
      project: projectWorkshopPublisherAdminHttpError,
    }));
  }));
}
