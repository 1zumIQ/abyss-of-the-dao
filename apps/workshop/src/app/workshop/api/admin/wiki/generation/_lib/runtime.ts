import 'server-only';

import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { runWorkshopWikiGenerationOperation, startWorkshopWikiGeneration } from '#workshop/provider/wiki-generation';

import { createWikiGenerationHttpHandlers } from './handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const wikiGenerationHttpHandlers = createWikiGenerationHttpHandlers({
  environment: process.env,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  requireAccess: (request, environment) => (
    requireWikiContentAdministrationAccess(request, requestIdentity, environment)
  ),
  readActorProfileId: async (request, environment) => (
    (await requestIdentity.readActor(request, environment))?.profileId ?? null
  ),
  startGeneration: startWorkshopWikiGeneration,
  runGenerationOperation: runWorkshopWikiGenerationOperation,
});
