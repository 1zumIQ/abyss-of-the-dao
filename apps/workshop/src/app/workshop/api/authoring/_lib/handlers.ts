import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  createNextVersionDraftBodySchemaV1,
  createNextVersionDraftCommandSchemaV1,
  deleteUnpublishedPackageBodySchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  workshopPackageRecordIdSchema,
} from '@daoyuan/editor/authoring/domain/contracts';
import {
  createWorkshopNextVersionDraft,
  deleteWorkshopUnpublishedPackage,
} from '@daoyuan/editor/authoring/server/package-mutations';
import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import { workshopScriptReviewPackageDeletionParticipant } from '@/platform/script-review/package-deletion';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { z } from 'zod';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  workshopCreatedNextVersionDraftHttpResponseSchemaV1,
  workshopDeletedUnpublishedPackageHttpResponseSchemaV1,
} from './http';
import type { DynamicParameters } from './mutation-http';
import {
  createWorkshopSectionMutationExecutor,
  type WorkshopSectionMutationHandlerDependencies,
} from './section-mutation-executor';
import { WORKSHOP_API_JSON_MAX_BYTES, WORKSHOP_API_NO_STORE_HEADERS } from '../../_lib/http';

const packageParametersSchema = z.strictObject({
  packageRecordId: workshopPackageRecordIdSchema,
});

export type WorkshopAuthoringHandlerDependencies = WorkshopSectionMutationHandlerDependencies
  & Readonly<{
    deferCleanupOutbox?: typeof deferWorkshopCleanupOutbox;
    packageDeletionParticipant?: typeof workshopScriptReviewPackageDeletionParticipant;
  }>;

export function createWorkshopAuthoringHttpHandlers(
  dependencies: WorkshopAuthoringHandlerDependencies,
) {
  const { execute } = createWorkshopSectionMutationExecutor(dependencies);
  const deferCleanupOutbox = dependencies.deferCleanupOutbox ?? deferWorkshopCleanupOutbox;
  const packageDeletionParticipant = dependencies.packageDeletionParticipant
    ?? workshopScriptReviewPackageDeletionParticipant;

  return Object.freeze({
    createNextVersion: (request: Request, params: Promise<DynamicParameters>) => execute(
      request,
      params,
      'POST',
      {
        bodySchema: createNextVersionDraftBodySchemaV1,
        parametersSchema: packageParametersSchema,
        commandSchema: createNextVersionDraftCommandSchemaV1,
        operation: 'create_next_version',
        maxBytes: WORKSHOP_API_JSON_MAX_BYTES,
        invoke: (actor, transaction, command) => createWorkshopNextVersionDraft(
          actor, transaction, command,
        ),
      },
      result => workshopBrowserJsonResponse(workshopCreatedNextVersionDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS }),
    ),

    deleteUnpublishedPackage: (
      request: Request,
      params: Promise<DynamicParameters>,
    ) => execute(
      request,
      params,
      'DELETE',
      {
        bodySchema: deleteUnpublishedPackageBodySchemaV1,
        parametersSchema: packageParametersSchema,
        commandSchema: deleteUnpublishedPackageCommandSchemaV1,
        operation: 'delete_unpublished_package',
        maxBytes: WORKSHOP_API_JSON_MAX_BYTES,
        invoke: (actor, transaction, command) => deleteWorkshopUnpublishedPackage(
          actor, transaction, command, { participant: packageDeletionParticipant },
        ),
      },
      (mutation) => {
        for (const outboxId of mutation.cleanupOutboxIds) {
          deferCleanupOutbox(outboxId, dependencies.environment);
        }
        return workshopBrowserJsonResponse(workshopDeletedUnpublishedPackageHttpResponseSchemaV1, {
          schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
          data: mutation.response,
        }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
      },
    ),
  });
}

export const workshopAuthoringHttpHandlers = createWorkshopAuthoringHttpHandlers({
  requestIdentity: createWorkshopRegistryBackedRequestIdentity(),
  environment: process.env,
});
