import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  updateDraftRelationsBodySchemaV1,
  updateDraftRelationsCommandSchemaV1,
} from '@daoyuan/editor/domain/section-mutations';
import { updateWorkshopDraftRelations } from '@daoyuan/editor/authoring/server/relation-mutation';

import type { DynamicParameters } from './mutation-http';
import {
  createWorkshopSectionMutationExecutor,
  workshopDraftParametersSchema,
  type WorkshopSectionMutationHandlerDependencies,
} from './section-mutation-executor';

/** Relations stay outside the shared section handlers so they keep Registry reads route-local. */
export function createWorkshopRelationsMutationHttpHandlers(
  dependencies: WorkshopSectionMutationHandlerDependencies,
) {
  const { saved } = createWorkshopSectionMutationExecutor(dependencies);

  return Object.freeze({
    updateRelations: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftRelationsBodySchemaV1,
        parametersSchema: workshopDraftParametersSchema,
        commandSchema: updateDraftRelationsCommandSchemaV1,
        operation: 'updateRelations',
        invoke: (actor, transaction, command) => updateWorkshopDraftRelations(
          actor, transaction, command,
        ),
      },
    ),
  });
}

export const workshopAuthoringRelationsMutationHandlers =
  createWorkshopRelationsMutationHttpHandlers({
    requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
    environment: process.env,
  });
