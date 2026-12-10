import { wikiGenerationCommandSchema } from '@daoyuan/workshop-administration/domain';
import { requireWikiContentAdministrationAccess } from '@daoyuan/workshop-administration/server/access-policy';
import { runWorkshopWikiGenerationOperation, startWorkshopWikiGeneration } from '#workshop/provider/wiki-generation';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { hasNoQueryParameters, parseWorkshopJson } from '@/app/workshop/api/_lib/http';
import { projectWorkshopPublisherAdminHttpError, workshopPublisherAdminHttpError } from '../../_lib/http';
import { wikiGenerationCommandResponse } from '../_lib/generation-command';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();
const commands = {
  startGeneration: startWorkshopWikiGeneration,
  runGenerationOperation: runWorkshopWikiGenerationOperation,
};

export async function POST(request: Request): Promise<Response> {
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
  return respondWorkshopRoute('administration', async () => {
    const actorProfileId = await requireWikiContentAdministrationAccess(request, requestIdentity, environment);
    if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
      return workshopPublisherAdminHttpError('INVALID_REQUEST');
    }
    const command = await parseWorkshopJson(request, wikiGenerationCommandSchema);
    if (!command.ok) return workshopPublisherAdminHttpError(command.code, command.status);
    const { rewrite, ...input } = command.value.data;
    return await wikiGenerationCommandResponse(
      request, commands,
      input.apply ? { actorProfileId, command: 'generate', input: command.value.data } : null,
      async () => ({
        ...input,
        ...(rewrite === true ? { review: true } : {}),
        origin: { trigger: 'manual', actorProfileId, retryOfRunId: null },
      }),
    );
  }, {
    request,
    subsystem: 'administration',
    operation: 'start_wiki_generation',
    project: projectWorkshopPublisherAdminHttpError,
  });
}
