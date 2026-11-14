import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { resetDraftBodyCodec, resetDraftCommandCodec, resetDraftResponseCodec } from '@daoyuan/editor/authoring/domain/contracts';
import { resetWorkshopDraftToRelease } from '@daoyuan/editor/authoring/server/reset-draft';
import { workshopDraftLocatorSchema } from '@daoyuan/editor/domain/contracts';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import { WORKSHOP_API_JSON_MAX_BYTES, WORKSHOP_API_NO_STORE_HEADERS } from '../../_lib/http';
import type { DynamicParameters } from './mutation-http';
import {
  createWorkshopSectionMutationExecutor,
  type WorkshopSectionMutationHandlerDependencies,
} from './section-mutation-executor';

export function createWorkshopDraftResetHandler(
  dependencies: WorkshopSectionMutationHandlerDependencies & Readonly<{ deferCleanupOutbox?: typeof deferWorkshopCleanupOutbox }>,
) {
  const { execute } = createWorkshopSectionMutationExecutor(dependencies);
  return (request: Request, params: Promise<DynamicParameters>) => execute(request, params, 'POST', {
    bodySchema: resetDraftBodyCodec.currentSchema,
    parametersSchema: workshopDraftLocatorSchema, commandSchema: resetDraftCommandCodec.currentSchema,
    operation: 'reset_draft_to_release', maxBytes: WORKSHOP_API_JSON_MAX_BYTES, invoke: resetWorkshopDraftToRelease,
  }, (mutation) => {
    for (const outboxId of mutation.cleanupOutboxIds) {
      (dependencies.deferCleanupOutbox ?? deferWorkshopCleanupOutbox)(outboxId, dependencies.environment);
    }
    return workshopBrowserJsonResponse(resetDraftResponseCodec.currentSchema,
      resetDraftResponseCodec.encode(mutation.response), { headers: WORKSHOP_API_NO_STORE_HEADERS });
  });
}

export const resetWorkshopDraft = createWorkshopDraftResetHandler({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(), environment: process.env,
});
