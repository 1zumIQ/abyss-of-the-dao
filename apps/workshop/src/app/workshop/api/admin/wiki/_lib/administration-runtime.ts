import 'server-only';

import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { withWorkshopDb } from '@/platform/database';
import { loadWorkshopAvailableReleaseDocument } from '@/platform/registry/materialized-runtime';
import { runWorkshopWikiGenerationOperation, startWorkshopWikiGeneration } from '#workshop/provider/wiki-generation';
import { requestWikiPublication } from '#workshop/provider/wiki-publication';

import { createWikiAdministrationHttpHandlers } from './administration-handlers';

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const wikiAdministrationHttpHandlers = createWikiAdministrationHttpHandlers({
  environment: process.env,
  evaluateMutationRequest: evaluateWorkshopBrowserMutation,
  requireAccess: (request, environment) => (
    requireWikiContentAdministrationAccess(request, requestIdentity, environment)
  ),
  readActorProfileId: async (request, environment) => (
    (await requestIdentity.readActor(request, environment))?.profileId ?? null
  ),
  database: withWorkshopDb,
  loadRelease: loadWorkshopAvailableReleaseDocument,
  startGeneration: startWorkshopWikiGeneration,
  runGenerationOperation: runWorkshopWikiGenerationOperation,
  requestPublication: () => requestWikiPublication('editor'),
});
