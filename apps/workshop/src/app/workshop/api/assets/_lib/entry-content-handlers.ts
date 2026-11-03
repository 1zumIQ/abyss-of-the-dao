import 'server-only';

import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import {
  createDrizzleWorkshopEntryContentPersistence,
} from '@daoyuan/assets/server/drizzle-entry-content-persistence';
import { createWorkshopEntryContentOperations } from '@daoyuan/assets/server/entry-content-operations';
import { applyDraftUpdate } from '@daoyuan/editor/authoring/server/drizzle-draft-write';
import { prepareWorkshopEntryContentResource } from '@daoyuan/editor/domain/entry-content-resource';
import {
  attachCreatedResourceEntry,
  replaceResourceEntrySource,
} from '@daoyuan/editor/domain/entry-resource-mutations';
import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { withWorkshopDb } from '@/platform/database';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopEntryContentHttpHandlers } from './handlers';

export const workshopEntryContentHttpHandlers = createWorkshopEntryContentHttpHandlers({
  createOperations: () => createWorkshopEntryContentOperations({
    persistence: createDrizzleWorkshopEntryContentPersistence(
      { apply: (transaction, record, createProposal) => applyDraftUpdate(transaction, record, createProposal) },
      { create: attachCreatedResourceEntry, replace: replaceResourceEntrySource },
    ),
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    blobPlatform: createWorkshopBlobPlatform(),
    runTransaction: operation => withWorkshopDb(
      database => database.transaction(operation),
      process.env,
    ),
    prepareEntryContent: prepareWorkshopEntryContentResource,
    isScriptAuthoringEnabled: evaluateWorkshopEditorScriptsAvailability,
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, process.env),
  }),
  environment: process.env,
  reportFailure: reportWorkshopFailure,
});
